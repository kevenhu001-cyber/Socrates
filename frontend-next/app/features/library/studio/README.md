# Socrates Studio

The Library's Studio templates create private artifact records through the existing
artifact API. The structured formats are `studio-checklist`, `studio-slides` and `studio-writing`.
Keep starter content in `starterTemplates.ts` and editor state in `studioTypes.ts`.
Never load or execute template scripts from a remote repository at runtime.

## Supported workflows

- Writing: start blank or save an editable copy from a Write response. Select
  a passage to polish or shorten it with the selected model. Changes require
  explicit acceptance. Export downloads the current Markdown, not the Studio JSON.
- Checklists: edit plain-text groups and tasks, toggle completion, and export GFM
  task-list Markdown. Completion is saved as data, not inferred from formatting.
- Slides: edit the structure, layouts, one local image per slide, and speaker notes;
  present in the browser and export an editable PPTX. The exporter is loaded only
  when requested. Existing PPTX originals remain unchanged when importing a
  text-only editable copy. Visual formatting, images, and animation are not
  transferred by text import.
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
