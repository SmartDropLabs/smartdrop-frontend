import { describe, expect, it, vi } from "vitest";
import { toCsv, downloadCsv, type CsvColumn } from "./csv";

type Row = { name: string; staked: string; apr: number };

const columns: CsvColumn<Row>[] = [
  { header: "Pool", value: (r) => r.name },
  { header: "Staked", value: (r) => r.staked },
  { header: "APR", value: (r) => r.apr },
];

describe("toCsv (#777)", () => {
  it("writes a header row and one CRLF-terminated line per row", () => {
    expect(toCsv([{ name: "XLM Pool", staked: "32000", apr: 13.8 }], columns)).toBe(
      "Pool,Staked,APR\r\nXLM Pool,32000,13.8\r\n",
    );
  });

  it("quotes fields containing commas, quotes or newlines", () => {
    const csv = toCsv([{ name: 'A "big", pool\nhere', staked: "45,000", apr: 1 }], columns);
    expect(csv).toBe('Pool,Staked,APR\r\n"A ""big"", pool\nhere","45,000",1\r\n');
  });

  it("neutralises values a spreadsheet would run as a formula", () => {
    const csv = toCsv([{ name: "=HYPERLINK(\"x\")", staked: "@SUM(A1)", apr: -2 }], columns);
    const [, line] = csv.split("\r\n");
    expect(line.startsWith("\"'=HYPERLINK(\"\"x\"\")\"")).toBe(true);
    expect(line).toContain(",'@SUM(A1),");
    // Numbers are data, not formulas: a negative number stays a number.
    expect(line.endsWith(",-2")).toBe(true);
  });

  it("writes only the header for no rows", () => {
    expect(toCsv([], columns)).toBe("Pool,Staked,APR\r\n");
  });
});

describe("downloadCsv (#866)", () => {
  it("creates a Blob whose first bytes are the UTF-8 BOM", async () => {
    const blobs: Blob[] = [];
    const originalBlob = globalThis.Blob;
    vi.stubGlobal("Blob", class extends originalBlob {
      constructor(parts: BlobPart[], options?: BlobPropertyBag) {
        super(parts, options);
        blobs.push(this);
      }
    });
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:fake"), revokeObjectURL: vi.fn() });
    const link = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
    vi.spyOn(document, "createElement").mockReturnValue(link as unknown as HTMLElement);
    vi.spyOn(document.body, "appendChild").mockImplementation(() => link as unknown as Node);

    downloadCsv("export.csv", "Header\r\nvalue\r\n");

    const created = blobs[0];
    const text = await created.text();
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.slice(1)).toBe("Header\r\nvalue\r\n");

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
