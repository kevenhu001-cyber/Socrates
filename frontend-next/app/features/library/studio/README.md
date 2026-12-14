# Socrates Studio

The Library's Studio templates create private artifact records through the existing
artifact API. The structured formats are `studio-checklist`, `studio-slides` and `studio-writing`.
Keep starter content in `starterTemplates.ts` and editor state in `studioTypes.ts`.
Never load or execute template scripts from a remote repository at runtime.

## Supported workflows

- Word: a `studio-writing` record with `format: "word"` stores Tiptap JSON in
  `content` and plain text in `body`. The editor supports headings, inline formatting,
  alignment, lists, tables and zoom. DOCX export creates editable paragraphs and tables.
  List markers are exported as text. The page is continuous, without print pagination.
- Markdown: older writing records remain Markdown. Edit source, use block shortcuts
  or preview GFM in split view. Remote images render as alt text. Export preserves source.
- From an uploaded DOCX or Markdown file, use the item menu to create a private
  editable copy. DOCX import reads the main XML text, basic emphasis and headings 1–3.
  It flattens tables to paragraphs and omits images, headers and page layout.
- AI writing: the selected provider receives the instruction and explicitly displayed
  selection or current slide text via ephemeral chat. Review, edit and apply the draft
  or cancel it. A deck draft uses a heading for each slide and a line of three hyphens
  between slides. Insertions follow the current slide or replace a blank starter.
  Local chat responses are fixtures and do not exercise a live model.
- Checklists: edit plain-text groups and tasks, toggle completion, and export GFM
  task-list Markdown. Completion is saved as data, not inferred from formatting.
- Slides: edit text boxes, pictures, and speaker notes, present in the browser, and
  export an editable PPTX. Import from a PPTX creates a separate copy, retaining
  positioned text, first-run typography, embedded PNG/JPEG/WebP pictures, and
  speaker notes where supported. Other aspect ratios are centered on 16:9.
  Mixed runs, themes, charts, SmartArt, and animation may be simplified or omitted;
  the original is unchanged.
- Studio sharing is not built in to the editor; export produces a file the user can
  share. Ask Socrates puts a text prompt in the composer without sending it.
- The local-only API stub keeps Studio data in memory until the dev server stops;
  the signed-in app uses the existing persistence and versioning endpoints.

## Public design and engineering references

- [Tiptap TaskItem](https://tiptap.dev/docs/editor/extensions/nodes/task-item):
  checked state, keyboard continuation, and accessible checkbox labels.
- [Slidev's official themes](https://github.com/slidevjs/themes): separate layout
  variants and slide content. Studio starters are original, not copied themes or
  external stock media.
- [PptxGenJS](https://github.com/gitbrent/PptxGenJS) (MIT): client-side editable
  PowerPoint generation.
