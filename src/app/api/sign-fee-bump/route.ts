import { NextResponse } from 'next/server';
import { Keypair, TransactionBuilder, Transaction } from '@stellar/stellar-sdk';
import { buildFeeBumpTransaction, sorobanService } from '@/lib/soroban';
import { networkPassphrase } from '@/config';
import {
  assertSponsorableInnerTransaction,
  feeBumpRateLimiter,
  highFeeBumpWarning,
} from '@/lib/feeBumpGuard';

async function handlePost(request: Request) {
  try {
    const sponsorSecret = process.env.STELLAR_FEE_SPONSOR_SECRET;
    if (!sponsorSecret) {
      console.error('[SignFeeBump] Sponsor secret (STELLAR_FEE_SPONSOR_SECRET) is not configured.');
      return NextResponse.json(
        { error: 'Fee sponsorship is temporarily unavailable' },
        { status: 500 },
      );
    }

    let body: { innerTxXdr?: string };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const { innerTxXdr } = body;
    if (!innerTxXdr) {
      return NextResponse.json({ error: 'Missing innerTxXdr in request body' }, { status: 400 });
    }

    // Rate-limit by caller IP before doing any parsing/RPC work (issue #124).
    const callerIp = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    if (!feeBumpRateLimiter.tryConsume(callerIp)) {
      return NextResponse.json(
        { error: 'Too many fee-bump requests. Please slow down.' },
        { status: 429 },
      );
    }

    // Load sponsor keypair
    let sponsorKeypair: Keypair;
    try {
      sponsorKeypair = Keypair.fromSecret(sponsorSecret);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[SignFeeBump] Invalid sponsor secret key format:', msg);
      return NextResponse.json(
        { error: 'Fee sponsorship is temporarily unavailable' },
        { status: 500 },
      );
    }

    // Parse the inner transaction
    let innerTxObj: Transaction;
    try {
      innerTxObj = TransactionBuilder.fromXDR(
        innerTxXdr,
        networkPassphrase,
      ) as Transaction;
    } catch (err: unknown) {
      // Log the SDK error server-side only — the client gets a stable,
      // generic message so parser internals are never disclosed (#594).
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[SignFeeBump] Failed to parse inner transaction XDR:', msg);
      return NextResponse.json(
        { error: 'Invalid inner transaction XDR' },
        { status: 400 },
      );
    }

    // Only fee-bump a signed lock_assets/unlock_assets call against a known
    // pool contract — never an arbitrary caller-supplied transaction (#124).
    try {
      const pools = await sorobanService.getFactoryPools();
      const knownPoolContractIds = new Set(pools.map((pool) => pool.contractAddress));
      assertSponsorableInnerTransaction(innerTxObj, knownPoolContractIds);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[SignFeeBump] Rejected non-sponsorable inner transaction:', msg);
      // Do not echo the assertion message: it describes internal policy and
      // contract topology (#594).
      return NextResponse.json(
        { error: 'Transaction is not eligible for fee sponsorship' },
        { status: 400 },
      );
    }

    // Build the fee-bump transaction
    const feeBumpTx = buildFeeBumpTransaction(
      innerTxObj,
      sponsorKeypair.publicKey(),
      networkPassphrase,
    );

    // Flag an unusually high bump fee (#753): it's derived from the
    // caller-supplied inner fee, so log it for the operator and pass a
    // warning back to the client.
    const warning = highFeeBumpWarning(feeBumpTx.fee);
    if (warning) {
      console.warn('[SignFeeBump] Unusually high fee bump:', feeBumpTx.fee, 'stroops');
    }

    // Sign the outer fee-bump envelope
    feeBumpTx.sign(sponsorKeypair);

    // Return the completed fee-bump transaction XDR
    return NextResponse.json({
      feeBumpTxXdr: feeBumpTx.toEnvelope().toXDR('base64'),
      ...(warning ? { warning } : {}),
    });
  } catch (error: unknown) {
    // Never return this error's message to the client: an unanticipated
    // failure here could be a Stellar SDK error about the sponsor secret's
    // format/structure, which would leak internal server configuration
    // details. Log it server-side and return a generic 500 message instead.
    console.error('[SignFeeBump] Server error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    );
  }
}

// Stamp the Secure flag on every cookie leaving this API route so session
// cookies are never sent over plain HTTP (#655).
function withSecureCookies(response: NextResponse): NextResponse {
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) {
    response.headers.delete('Set-Cookie');
    for (const cookie of cookies) {
      // Guard against a duplicate Secure attribute (#860): a cookie string
      // that already contains ";Secure" (any casing, optional spaces) must
      // not get a second one appended.
      const hasSecure = /(^|;)\s*secure\b/i.test(cookie);
      response.headers.append('Set-Cookie', hasSecure ? cookie : `${cookie}; Secure`);
    }
  }
  return response;
}

/**
 * One structured line per request (#787): id, outcome status and latency.
 * Deliberately omits the body, XDR, caller IP and anything derived from the
 * sponsor secret — this route handles signing material, so the log must be
 * safe to ship to any log sink. An inbound `x-request-id` is reused so the
 * line can be matched to the client/proxy log for the same call.
 */
export function logFeeBumpRequest(entry: {
  requestId: string;
  status: number;
  durationMs: number;
}): void {
  const line = JSON.stringify({ route: '/api/sign-fee-bump', ...entry });
  if (entry.status >= 500) {
    console.error('[SignFeeBump] request', line);
  } else {
    console.info('[SignFeeBump] request', line);
  }
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const requestId = request.headers.get('x-request-id') || crypto.randomUUID();
  const response = withSecureCookies(await handlePost(request));
  response.headers.set('x-request-id', requestId);
  logFeeBumpRequest({ requestId, status: response.status, durationMs: Date.now() - startedAt });
  return response;
}
