<!-- Server-owned lazy prompt contracts, served on demand through
     get_ui_contract({kind:"prompt",section:"<name>"}).

     One `## <name>` section per contract; the section index is generated
     from the headings, so adding a section needs no schema change. The
     file is hot-reloaded through server/src/lib/prompts.ts like every
     other prompt file.

     Only details that are safe to fetch on demand belong here: a rule
     needed to decide whether a call is required stays inline in the
     routing hints, because the model cannot fetch a contract it does not
     know it needs. -->

## interactive-bindings

Group interactive visuals, their bound controls and the readouts into one panel, with initial values in the node's root state. Use a demonstration node for recomputation over time or as inputs change, and math_construction for editable GeoGebra objects. Use a native node of type "learning" for learning cards. Keep static rows of facts in Markdown tables; use interactive tables only for local sorting or rows bound to declared local state. Look up an advanced contract only when available and necessary.
