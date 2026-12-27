import { useEffect } from 'react';
import Link from '@tiptap/extension-link';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { RichTextDocument } from '../types';

export interface RichTextEditorProps {
  id?: string;
  label: string;
  value: RichTextDocument | null | undefined;
  onChange: (doc: RichTextDocument) => void;
  placeholder?: string;
  helpText?: string;
}

const EMPTY_DOC: RichTextDocument = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

/**
 * TipTap v2 WYSIWYG rich-text editor outputting native Kist CMS TipTap JSON.
 * Intentionally exposes only H2 and H3 (never H1) so charity pages always
 * maintain valid WCAG 2.1 heading hierarchy.
 */
export function RichTextEditor({
  id,
  label,
  value,
  onChange,
  helpText,
}: RichTextEditorProps) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          rel: 'noopener noreferrer',
        },
        validate: (href) =>
          /^(https?:\/\/|mailto:|tel:|\/|#)/i.test(href.trim()),
      }),
    ],
    content: value?.type === 'doc' ? value : EMPTY_DOC,
    editorProps: {
      attributes: {
        ...(id ? { id } : {}),
        'aria-label': label,
        class: 'ks-rte-surface',
      },
    },
    onUpdate({ editor: instance }) {
      onChange(instance.getJSON() as RichTextDocument);
    },
  });

  // Sync external document switches (e.g. changing active locale or entry)
  useEffect(() => {
    if (!editor) return;
    const next = value?.type === 'doc' ? value : EMPTY_DOC;
    const currentJson = JSON.stringify(editor.getJSON());
    const nextJson = JSON.stringify(next);
    if (currentJson !== nextJson) {
      editor.commands.setContent(next, false);
    }
  }, [editor, value]);

  function handleToggleLink() {
    if (!editor) return;
    const prev = editor.getAttributes('link').href as string | undefined;
    const raw = window.prompt('Enter link URL (https://..., mailto:..., tel:..., or /path):', prev ?? 'https://');
    if (raw === null) return;
    const trimmed = raw.trim();
    if (!trimmed) {
      editor.chain().focus().unsetLink().run();
      return;
    }
    if (!/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(trimmed)) {
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run();
  }

  return (
    <div className="ks-field">
      <label className="ks-label" htmlFor={id}>
        {label}
      </label>
      <div className="ks-rte-wrapper">
        {editor && (
          <div className="ks-rte-toolbar" role="toolbar" aria-label={`${label} formatting`}>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('heading', { level: 2 }) ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('heading', { level: 2 })}
              onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
            >
              H2
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('heading', { level: 3 }) ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('heading', { level: 3 })}
              onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
            >
              H3
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('bold') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('bold')}
              onClick={() => editor.chain().focus().toggleBold().run()}
            >
              Bold
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('italic') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('italic')}
              onClick={() => editor.chain().focus().toggleItalic().run()}
            >
              Italic
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('bulletList') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('bulletList')}
              onClick={() => editor.chain().focus().toggleBulletList().run()}
            >
              Bullets
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('orderedList') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('orderedList')}
              onClick={() => editor.chain().focus().toggleOrderedList().run()}
            >
              Numbers
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('blockquote') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('blockquote')}
              onClick={() => editor.chain().focus().toggleBlockquote().run()}
            >
              Quote
            </button>
            <button
              type="button"
              className={`ks-rte-btn ${editor.isActive('link') ? 'ks-rte-btn-active' : ''}`}
              aria-pressed={editor.isActive('link')}
              onClick={handleToggleLink}
            >
              Link
            </button>
          </div>
        )}
        <EditorContent editor={editor} />
      </div>
      {helpText && <p className="ks-help">{helpText}</p>}
    </div>
  );
}
