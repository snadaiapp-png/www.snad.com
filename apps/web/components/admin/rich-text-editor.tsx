'use client';

import { useEffect, useRef, useState } from 'react';
import type { Dict } from '@/lib/i18n';

/**
 * Lightweight rich-text editor for the CMS (contentEditable + execCommand).
 * SECURITY: the HTML it produces is ALWAYS re-sanitized server-side
 * (lib/rich-text.ts) before persistence — the editor is a convenience,
 * never the trust boundary.
 */
export default function RichTextEditor({
  value, onChange, rtl, d, minHeight,
}: {
  value: string; onChange: (html: string) => void; rtl: boolean; d: Dict; minHeight?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [dir, setDir] = useState<'rtl' | 'ltr'>(rtl ? 'rtl' : 'ltr');
  const ac = d.ac;

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== value) ref.current.innerHTML = value || '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function exec(cmd: string, arg?: string) {
    ref.current?.focus();
    document.execCommand(cmd, false, arg);
    emit();
  }

  function emit() {
    if (ref.current) onChange(ref.current.innerHTML);
  }

  function addLink() {
    const url = window.prompt(rtl ? 'الرابط (https:// أو /مسار)' : 'URL (https:// or /path)');
    if (!url) return;
    exec('createLink', url);
  }

  const btn = 'rte-btn';

  return (
    <div>
      <div className="rte-toolbar" role="toolbar" aria-label="rich text">
        <button type="button" className={btn} title={ac.rteH2} onClick={() => exec('formatBlock', '<h2>')}><strong>H2</strong></button>
        <button type="button" className={btn} title={ac.rteH3} onClick={() => exec('formatBlock', '<h3>')}><strong>H3</strong></button>
        <button type="button" className={btn} title={ac.rteP} onClick={() => exec('formatBlock', '<p>')}>¶</button>
        <span className="mx-1 h-5 w-px bg-ink-100" aria-hidden />
        <button type="button" className={btn} title={ac.rteBold} onClick={() => exec('bold')}><b>B</b></button>
        <button type="button" className={btn} title={ac.rteItalic} onClick={() => exec('italic')}><i>I</i></button>
        <button type="button" className={btn} title={ac.rteUl} onClick={() => exec('insertUnorderedList')}>•≡</button>
        <button type="button" className={btn} title={ac.rteOl} onClick={() => exec('insertOrderedList')}>1≡</button>
        <button type="button" className={btn} title={ac.rteLink} onClick={addLink}>🔗</button>
        <span className="mx-1 h-5 w-px bg-ink-100" aria-hidden />
        <button type="button" className={btn} title={ac.rteAlignStart} onClick={() => exec('justifyLeft')}>⬅</button>
        <button type="button" className={btn} title={ac.rteAlignCenter} onClick={() => exec('justifyCenter')}>↔</button>
        <button type="button" className={btn} title={ac.rteAlignEnd} onClick={() => exec('justifyRight')}>➡</button>
        <span className="mx-1 h-5 w-px bg-ink-100" aria-hidden />
        <button type="button" className={btn} title={ac.rteDirRtl} onClick={() => { setDir('rtl'); }}>RTL</button>
        <button type="button" className={btn} title={ac.rteDirLtr} onClick={() => { setDir('ltr'); }}>LTR</button>
        <span className="mx-1 h-5 w-px bg-ink-100" aria-hidden />
        <button type="button" className={btn} title={ac.rteUndo} onClick={() => exec('undo')}>↺</button>
        <button type="button" className={btn} title={ac.rteRedo} onClick={() => exec('redo')}>↻</button>
        <button type="button" className={btn} title={ac.rteClear} onClick={() => exec('removeFormat')}>⌫</button>
      </div>
      <div
        ref={ref}
        className="rte-area"
        dir={dir}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ac.rtePlaceholder}
        style={minHeight ? { minHeight } : undefined}
        onInput={emit}
        onBlur={emit}
        data-placeholder={ac.rtePlaceholder}
      />
    </div>
  );
}
