/** @jest-environment node */
import { Buffer } from "buffer";
import {
    FORMATS,
    MAX_WIDTH,
    MIN_WIDTH,
    SIZES,
    buildPdf,
    exportFileName,
    fitsPdfText,
    formatById,
    imageHeight,
    pdfText,
    sizeLabel,
    textLineImage,
    widthFor,
} from "../../views/nameCloud/name_cloud_export.js";

describe("formats and sizes", () => {
    it("offers PNG, JPG and PDF, and only asks for a size for the pictures", () => {
        expect(FORMATS.map((f) => [f.id, f.sized])).toEqual([
            ["png", true],
            ["jpg", true],
            ["pdf", false],
        ]);
        expect(formatById("nonsense").id).toBe("png");
    });

    it("has small, medium and large sizes that keep the tree's shape", () => {
        expect(SIZES.map((s) => s.id)).toEqual(["small", "medium", "large"]);
        expect(imageHeight(1000)).toBe(880);
        expect(imageHeight(1600)).toBe(1408);
        expect(sizeLabel(1600)).toBe("1,600 × 1,408 pixels");
    });

    it("gives the width for a size, and checks a custom width", () => {
        expect(widthFor("small")).toBe(800);
        expect(widthFor("large")).toBe(3200);
        expect(widthFor("custom", "2500")).toBe(2500);
        expect(widthFor("custom", "2500.4")).toBe(2500);
        expect(widthFor("custom", MIN_WIDTH - 1)).toBe(0);
        expect(widthFor("custom", MAX_WIDTH + 1)).toBe(0);
        expect(widthFor("custom", "")).toBe(0);
        expect(widthFor("custom", "wide")).toBe(0);
        expect(widthFor("huge")).toBe(0);
    });

    it("names the file for the profile, with the width for pictures", () => {
        expect(exportFileName("Robinson-27274", "png", 1600)).toBe("name-cloud-Robinson-27274-1600px.png");
        expect(exportFileName("Robinson-27274", "jpg", 800)).toBe("name-cloud-Robinson-27274-800px.jpg");
        expect(exportFileName("Robinson-27274", "pdf", 0)).toBe("name-cloud-Robinson-27274.pdf");
    });
});

describe("pdfText", () => {
    it("escapes what PDF treats specially, and replaces letters outside Latin-1", () => {
        expect(pdfText("a (b) c\\d")).toBe("a \\(b\\) c\\\\d");
        expect(pdfText("Zoë Müller")).toBe("Zoë Müller");
        expect(pdfText("Łukasz 李")).toBe("?ukasz ?");
        expect(pdfText("two\nlines")).toBe("two lines");
    });
});

describe("fitsPdfText", () => {
    it("is true for Latin-1 text and false for other alphabets", () => {
        expect(fitsPdfText("Zoë Müller (1850)")).toBe(true);
        expect(fitsPdfText("two\nlines")).toBe(true);
        expect(fitsPdfText("Łukasz")).toBe(false);
        expect(fitsPdfText("李 Smith")).toBe(false);
        expect(fitsPdfText("Иванов")).toBe(false);
    });
});

describe("textLineImage", () => {
    const withCanvas = (blob) => {
        const g = {
            font: "",
            fillStyle: "",
            textBaseline: "",
            measureText: jest.fn(() => ({ width: 800 })),
            fillRect: jest.fn(),
            fillText: jest.fn(),
        };
        const canvas = {
            width: 0,
            height: 0,
            getContext: () => g,
            toBlob: (done) => done(blob),
        };
        global.document = { createElement: () => canvas };
        return { g, canvas };
    };
    afterEach(() => delete global.document);

    it("draws the line on a canvas and returns the JPEG with its size on the page", async () => {
        const blob = new Blob([Uint8Array.from([0xff, 0xd8, 1, 2, 0xff, 0xd9])]);
        const { g } = withCanvas(blob);
        const line = await textLineImage("李 Smith", { points: 20, bold: true, maxPoints: 1000 });
        expect(g.fillText).toHaveBeenCalledWith("李 Smith", 2, 80);
        expect(Array.from(line.jpeg)).toEqual([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
        expect(line.pixelWidth).toBe(804);
        expect(line.width).toBe(201);
        expect(line.height).toBe(26);
    });

    it("makes the line smaller when it would be wider than the page allows", async () => {
        const { g } = withCanvas(new Blob([Uint8Array.from([0xff, 0xd8, 0xff, 0xd9])]));
        const line = await textLineImage("a very long title", { points: 20, maxPoints: 100 });
        expect(line.width).toBeLessThanOrEqual(101);
        expect(g.font).toContain("px");
    });

    it("is null when the browser cannot make a picture", async () => {
        withCanvas(null);
        expect(await textLineImage("x", { points: 10, maxPoints: 100 })).toBeNull();
    });
});

describe("buildPdf", () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]);
    const make = (extra = {}) =>
        buildPdf({
            jpeg,
            pixelWidth: 2400,
            pixelHeight: 2112,
            title: "Name Cloud of A (B)",
            caption: "5 surnames.",
            ...extra,
        });
    const text = (pdf) => Buffer.from(pdf).toString("latin1");

    it("is a PDF with one page, the picture as a JPEG, and the title and caption", () => {
        const pdf = make();
        const t = text(pdf);
        expect(t.startsWith("%PDF-1.4")).toBe(true);
        expect(t.trimEnd().endsWith("%%EOF")).toBe(true);
        expect(t).toContain("/Count 1");
        expect(t).toContain("/Filter /DCTDecode");
        expect(t).toContain("/Width 2400 /Height 2112");
        expect(t).toContain("(Name Cloud of A \\(B\\)) Tj");
        expect(t).toContain("(5 surnames.) Tj");
        expect(Buffer.from(pdf).includes(Buffer.from(jpeg))).toBe(true);
    });

    it("has a cross-reference table whose offsets point at the objects", () => {
        const pdf = make();
        const t = text(pdf);
        const startxref = parseInt(t.match(/startxref\n(\d+)/)[1], 10);
        expect(t.slice(startxref, startxref + 4)).toBe("xref");
        const entries = [...t.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => parseInt(m[1], 10));
        expect(entries).toHaveLength(7);
        entries.forEach((offset, i) =>
            expect(t.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`)
        );
    });

    it("puts a title or note that needs other alphabets in as a picture of the line", () => {
        const line = {
            jpeg: Uint8Array.from([0xff, 0xd8, 9, 9, 9, 0xff, 0xd9]),
            pixelWidth: 400,
            pixelHeight: 80,
            width: 100,
            height: 20,
        };
        const t = text(make({ title: "李 Smith", titleImage: line }));
        expect(t).toContain("/Im1 8 0 R");
        expect(t).not.toContain("/Im2");
        expect(t).toContain("/Im1 Do");
        expect(t).not.toContain("BT /F1 ");
        expect(t).toContain("/Width 400 /Height 80");
        const both = text(make({ titleImage: line, captionImage: line }));
        expect(both).toContain("/Im1 8 0 R /Im2 9 0 R");
        expect(both).toContain("/Count 1");
        const startxref = parseInt(both.match(/startxref\n(\d+)/)[1], 10);
        const entries = [...both.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => parseInt(m[1], 10));
        expect(entries).toHaveLength(9);
        entries.forEach((offset, i) =>
            expect(both.slice(offset, offset + `${i + 1} 0 obj`.length)).toBe(`${i + 1} 0 obj`)
        );
        expect(text(make({ captionImage: line }))).toContain("/Im2 8 0 R");
    });

    it("declares a stream length that matches the picture's bytes", () => {
        const t = text(make());
        expect(t).toContain(`/Length ${jpeg.length} >>`);
    });

    it("uses the paper chosen", () => {
        expect(text(make({ paper: "letter" }))).toContain("/MediaBox [0 0 612 792]");
        expect(text(make({ paper: "a4" }))).toContain("/MediaBox [0 0 595.28 841.89]");
        expect(text(make({ paper: "nonsense" }))).toContain("/MediaBox [0 0 612 792]");
    });

    it("shrinks a very long title to fit the page", () => {
        const size = (t) => parseFloat(t.match(/\/F1 ([\d.]+) Tf/)[1]);
        expect(size(text(make()))).toBe(20);
        expect(size(text(make({ title: "Name Cloud of " + "Longname ".repeat(12) })))).toBeLessThan(10);
    });
});
