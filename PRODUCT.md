# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Self-directed learners who want durable understanding rather than a finished answer. They often arrive with a difficult concept, an unfinished explanation, course material, or a topic they want to revisit over multiple sessions. Secondary use can include students and professionals, but the primary user is the self-directed learner confirmed by the project owner.

Socrates is not aimed at single-fact lookups with no follow-up, one-shot code generation, or backend-only integrations.

## Product Purpose

Socrates is an AI learning workspace built for curiosity, reasoning, and lasting understanding. It helps people ask better questions, explain ideas in their own words, test what they know, and keep the connections worth remembering.

Success means the learner can retrieve, explain, connect, and use an idea later — not merely that the assistant produced a fluent answer in the moment.

## Positioning

Socrates should be best known for connecting ideas over time. Its meaningfully different mechanism is cumulative learning context: the knowledge map, recall queue, mistake book, review, diagnostics, and prior attempts stay visible across sessions instead of treating every prompt as isolated.

The product combines that tutor memory with a capable assistant in the same workspace: documents, projects, model choice, research and execution tools, files, and sharing are part of the learning workflow rather than separate demos.

## Operating Context

People use Socrates through the production web app, with a native Android client on the same API and a public marketing/docs site in English and Chinese. Learning workflows include Socratic dialogue, focused tutor modes, generated exams, review, mistake resolution, knowledge-map exploration, document-based questions, and general assistant chat.

The workspace can use uploaded documents and images, projects, scoped memory, searchable sessions, a file library, scheduled tasks, web research, page fetching, Python execution, connector-backed tool calls, and read-only sharing. Feature availability can vary by mode, configured provider, plan, and deployment.

## Capabilities and Constraints

Confirmed product facts future work must preserve:

- Learning over quick answers: the interface should reward the next question, the learner's own explanation, retrieval, revision, and visible reasoning.
- Memory across sessions: ideas, mistakes, connections, review state, and prior attempts should accumulate rather than reset.
- Privacy and user control: Socrates does not train on user conversations; sessions can be exported or deleted from the account page.
- Model and provider choice: the product is model-agnostic, supports multiple providers, and supports bring-your-own-key from the Free tier upward.
- Platform reach: the product includes the web app and a native Android client; the web tree is the production design surface recorded here, while Android owns its native implementation.
- Language: English and Chinese are both supported public/product languages; CJK text must remain a first-class layout case.
- Security-sensitive execution and credentials are constrained by the server design; visual work must not imply untrusted code or provider credentials are safe outside those constraints.

Open or variable facts:

- Exact feature availability depends on plan, provider, deployment, and platform.
- The Android client may need its own workspace-specific product record if native design work begins there.

## Brand Commitments

The product name is **Socrates**. The core promise is **“Understanding begins with a question.”** The voice is plain, calm, intellectually honest, and precise: uncertainty should be stated plainly rather than hidden behind fluent language.

Existing brand assets live in `assets/brand/`; application raster aliases use the existing repository logo/favicon assets and the byte-copy rule in `AGENTS.md`. The NASA/space imagery used by the public site is established marketing imagery, not a license to invent unrelated imagery or claims. Do not fabricate testimonials, credentials, employee identities, partnerships, benchmarks, or customer evidence.

## Evidence on Hand

- Product and marketing copy in `site/`, including the product, principles, guide, privacy, and research pages, in English and Chinese.
- Dated application captures in `docs/assets/parity-2026-10-19/`; they are historical evidence, not current visual authority.
- The production frontend and API implementation in `frontend-next/`, `server/`, `packages/`, and `apps/socrates-android/`.
- Brand source artwork in `assets/brand/` and font assets in `assets/font/`.

No independent customer testimonials, case studies, or verified outcome studies are confirmed in the repository; do not invent them.

## Product Principles

1. **Questions over performance.** Make it safe to begin with an incomplete thought; reward the next articulate question rather than the longest answer.
2. **Context over novelty.** Remember the path into a question; keep the map, recall queue, and earlier attempts visible.
3. **Practice over consumption.** Favor retrieval, explanation, revision, exams, and mistake resolution over passive output volume.
4. **Clarity over spectacle.** Give ideas room to breathe; use restrained pacing, plain language, and quiet interface behavior.
5. **Care with confidence.** Say what is uncertain, protect user agency, and never paper over a knowledge or evidence gap.

## Accessibility & Inclusion

The production web UI is expected to preserve keyboard access, focus return, readable contrast, text wrapping and zoom, reduced motion, forced-colors behavior, safe areas, responsive layouts, and both English and CJK text. Touch targets follow the established 44px mobile/coarse-pointer requirement. Learning content must remain understandable rather than hidden behind decorative or motion-heavy presentation.
