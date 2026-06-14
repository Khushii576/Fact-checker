import { NextResponse } from "next/server";
import { analyzePdfText } from "@/lib/factcheck";
import DOMMatrix from "@thednp/dommatrix";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const runtime = "nodejs";

if (!globalThis.DOMMatrix) {
  globalThis.DOMMatrix = DOMMatrix as unknown as typeof globalThis.DOMMatrix;
}

function getPdfParseWorkerUrl() {
  return pathToFileURL(
    resolve(process.cwd(), "node_modules/pdf-parse/dist/pdf-parse/web/pdf.worker.mjs"),
  ).href;
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please upload a PDF file." }, { status: 400 });
    }

    const fileName = file.name || "uploaded.pdf";

    if (!fileName.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      return NextResponse.json({ error: "Only PDF files are supported." }, { status: 400 });
    }

    const pdfBuffer = Buffer.from(await file.arrayBuffer());
    const { PDFParse } = await import("pdf-parse");
    PDFParse.setWorker(getPdfParseWorkerUrl());
    const parser = new PDFParse({ data: pdfBuffer });
    const pdfResult = await parser.getText();
    await parser.destroy();
    const report = await analyzePdfText(pdfResult.text ?? "", fileName);

    return NextResponse.json(report);
  } catch (error) {
    const message = error instanceof Error ? error.message : "PDF analysis failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}