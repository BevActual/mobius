# PDF app: plan

Andrew approved a PDF app on 2026-12-10: an Acrobat-style app to view, highlight, comment, fill forms, sign, and
merge, split or reorder pages. It needs no server and no Nextcloud.

## What it is for

Open a PDF someone sent, read it, mark it up, fill it in, sign it, and send it back. It also handles the page jobs
people now use websites for: putting PDFs together, taking pages out, turning pages and changing their order.

## Pieces

- **Reading** uses pdf.js (Apache-2.0, `pdfjs-dist`): the same viewer Firefox uses. It gives text you can select and
  find, links, forms, and its own annotation editors (highlight, ink, free text).
- **Page changes** use pdf-lib (MIT): reorder, delete, rotate, extract to a new PDF, put in pages from another PDF, and
  stamp a signature picture. Each change rewrites the file and is one Undo step.
- **Files** are kept as the PDF itself in `workspace/pdf/<folder>/<name>.pdf`, with no sidecar. Marks, form answers and
  signatures go into the PDF, so any other PDF reader shows them. The host keeps PDFs as bytes. It lists them by name,
  never reads them as text, and saves only over the version that was read. If the file changed elsewhere, the save is
  refused.
- **Mobius** reads a PDF through `files.read pdf/*`. **Ask about this PDF** hands the open file's text to the chat.
  Mobius does not change PDFs in round 1.

## Round 1 (this PR)

Read with find (Ctrl+F) and zoom; fill form fields; highlight, draw, and add text notes; sign by drawing or typing a
signature and clicking where it goes (the signature is kept on this computer for next time); a Pages view to drag pages
into order and rotate, delete, extract, or put in pages from another PDF; drop PDFs on the window to bring them
in; New blank PDF; Undo/Redo; Ask about this PDF.

## Round 2: comments (done)

Comments are PDF Text annotations with their own bubble picture (`/AP`), replies are Text annotations `/IRT`
their parent, and Done is a hidden Review state (`/StateModel Review`, `/State Completed` or `None`), as Acrobat
writes them (`pdf-comments.ts`). The list reads every annotation with pdf.js (`intent: 'any'`, so hidden states are
seen) and leaves out links, fields and pop-ups. Deleting a mark takes what answers it too.

## Round 3: Mobius fills in forms (done)

`pdf-fill.ts` reads each field with pdf.js (widget annotations) and the words printed just left of it or on the line
above, and sends that list with the PDF's words. Mobius answers with the agent tool `pdf.fill` (path + values by field
name; `crates/mobius-host/src/apps/docs/pdf_tools.rs`), which only hands the answers to the window (`pdf.takeFill`, event
`mobius:pdf-fill`): the window puts them in with pdf-lib as one Undo step and marks the fields dashed until Keep;
Discard is that Undo step. A choice the field does not have, or text over its length, is left out and listed.

## Later

- Real digital signatures (certificate, PKCS#7) beside the drawn signature.
- Redaction that removes the text underneath, not only covers it.
- Fill and sign flow for forms without fields: detect lines and boxes.
- OCR for scanned pages, compress, password protect, PDF/A.
- Print, and Save as from Docs, Sheets and Slides straight into the PDF app.
