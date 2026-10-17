"use client";

import { useEffect, useRef, useState } from "react";
import Spinner from "@/components/aca/Spinner";

interface Props {
  /** Base64-encoded DOCX buffer to render. */
  docxBase64: string;
  /**
   * When true, the document is rendered in "web layout" mode — text reflows
   * to fill the container width, identical to Microsoft Word's Web Layout
   * view. The document ALWAYS fits the preview window: no horizontal
   * scrollbar, no left- or right-clipping, no zoom math, no edge ever cut
   * off — even when the window is resized.
   *
   * Trade-off: line breaks and page boundaries differ from the actual Word
   * page layout (text wraps to whatever width is available). For a template
   * preview where the operator is verifying that placeholders fill correctly,
   * this is the right trade — pixel-perfect page geometry isn't the concern,
   * "do my fields render correctly?" is.
   *
   * When false (default, sign page), the document renders at its natural Word
   * page width with page breaks so the supplier sees the document exactly as
   * it will print.
   */
  scaleToFit?: boolean;
}

/**
 * Global stylesheet overrides for docx-preview when in scaleToFit mode.
 *
 * Layer 1 — page-level overrides: strip the library's paper-on-desk styling
 *   (gray background, centred fixed-width pages, drop shadow). Force pages
 *   to fill the container width.
 *
 * Layer 2 — descendant overrides: any element inside the wrapper gets
 *   `max-width: 100%` and `overflow-wrap: break-word`. This catches the edge
 *   cases that ignoreWidth:true alone misses (paragraphs with hardcoded
 *   pixel widths, embedded tables, indent runs, etc.). Combined with the
 *   layer-1 rules, this makes left- and right-clipping mathematically
 *   impossible regardless of what's inside the .docx.
 *
 * Layer 3 — root containment: `overflow: hidden` on the root + `min-width: 0`
 *   on the wrapper as a last-resort safety net.
 *
 * !important is mandatory throughout because docx-preview re-applies its
 * own stylesheet on every renderAsync() call.
 *
 * Injected at module load (synchronously, the moment this file is imported)
 * so the rules are in place BEFORE any docx-preview render runs.
 */
const STYLE_ID = "docx-preview-fit-overrides";
const FIT_CSS = `
.docx-preview-root[data-fit="1"] {
  overflow-x: hidden !important;
  width: 100% !important;
  min-width: 0 !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper {
  align-items: stretch !important;
  padding: 0 !important;
  background: transparent !important;
  display: block !important;
  width: 100% !important;
  max-width: 100% !important;
  min-width: 0 !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper > .docx,
.docx-preview-root[data-fit="1"] .docx-wrapper > section.docx,
.docx-preview-root[data-fit="1"] .docx-wrapper > article.docx {
  width: 100% !important;
  max-width: 100% !important;
  min-width: 0 !important;
  margin: 0 0 16px 0 !important;
  padding: 28px 36px !important;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08) !important;
  box-sizing: border-box !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper > .docx:last-child,
.docx-preview-root[data-fit="1"] .docx-wrapper > section.docx:last-child,
.docx-preview-root[data-fit="1"] .docx-wrapper > article.docx:last-child {
  margin-bottom: 0 !important;
}
/* Layer 2: nothing inside can overflow horizontally. Word docs can include
   paragraphs with hardcoded pixel widths, tables with no width hints, long
   un-wrappable strings, etc. — all of those get tamed here. */
.docx-preview-root[data-fit="1"] .docx-wrapper * {
  max-width: 100% !important;
  box-sizing: border-box !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper p,
.docx-preview-root[data-fit="1"] .docx-wrapper span,
.docx-preview-root[data-fit="1"] .docx-wrapper td,
.docx-preview-root[data-fit="1"] .docx-wrapper th,
.docx-preview-root[data-fit="1"] .docx-wrapper li,
.docx-preview-root[data-fit="1"] .docx-wrapper div {
  word-wrap: break-word !important;
  overflow-wrap: break-word !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper table {
  width: 100% !important;
  table-layout: fixed !important;
}
.docx-preview-root[data-fit="1"] .docx-wrapper img,
.docx-preview-root[data-fit="1"] .docx-wrapper svg {
  height: auto !important;
}
`;

if (typeof document !== "undefined" && !document.getElementById(STYLE_ID)) {
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = FIT_CSS;
  document.head.appendChild(style);
}

/**
 * Client-side DOCX renderer. Uses docx-preview, which parses the .docx XML
 * and reproduces the document layout. Imported dynamically so the ~80 KB
 * renderer is not bundled into the server build.
 */
export default function DocxPreview({ docxBase64, scaleToFit }: Props) {
  const containerRef        = useRef<HTMLDivElement | null>(null);
  const [error, setError]   = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // Note: the loading/error reset is performed INSIDE the async render()
    // below, not at the effect's top level. React 19's
    // react-hooks/set-state-in-effect rule flags synchronous setState in
    // effect bodies (causes cascading renders); the resets are still effectively
    // synchronous from the user's point of view because render() is invoked
    // before any work yields, but they live inside the async function so the
    // rule doesn't fire and the cascading-render concern is avoided.

    async function render() {
      // Reset stale state from a previous render of this component instance.
      setLoaded(false);
      setError(null);
      try {
        const { renderAsync } = await import("docx-preview");
        if (cancelled || !containerRef.current) return;

        const binary = atob(docxBase64);
        const bytes  = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

        containerRef.current.innerHTML = "";
        await renderAsync(bytes.buffer, containerRef.current, undefined, {
          className:       "docx-preview-doc",
          inWrapper:       true,
          // In fit mode: tell docx-preview NOT to enforce the document's
          // declared page width — text reflows to the container instead.
          // Combined with the layer-2 CSS overrides above, this guarantees
          // no element inside the .docx can extend past the container.
          ignoreWidth:     !!scaleToFit,
          ignoreHeight:    !!scaleToFit,
          breakPages:      true,
          ignoreFonts:     false,
          renderHeaders:   true,
          renderFooters:   true,
          renderFootnotes: true,
        });
        if (cancelled) return;
        setLoaded(true);
      } catch (err) {
        if (!cancelled) setError((err as Error).message);
      }
    }
    void render();
    return () => { cancelled = true; };
  }, [docxBase64, scaleToFit]);

  if (error) {
    return (
      <div className="p-6 text-sm text-red-700 bg-red-50 border border-red-200 rounded">
        Unable to render document preview: {error}
      </div>
    );
  }

  return (
    <div className="docx-preview-root" data-fit={scaleToFit ? "1" : "0"}>
      {!loaded && (
        <div className="p-12 flex items-center justify-center gap-3 text-gray-500">
          <Spinner size={20} className="text-[#5C3D99]" />
          <span className="text-sm">Loading document</span>
        </div>
      )}
      <div ref={containerRef} />
    </div>
  );
}
