# SITE.Z landing-page editing guide

## Which file controls the landing page?

The current public landing page is `index (5).html`. Rename it to `index.html` in the repository. The page's visual styling is in `landing.css`.

- `index.html`: page content, headings, paragraphs, navigation links, feature descriptions and section order.
- `landing.css`: colours, fonts, spacing, layout, mobile behaviour and button appearance.
- `app.html`: the actual application; editing the landing page does not require changing this file.

## Easiest way to edit it yourself

### Option A — GitHub in your browser
1. Open the SITE.Z repository.
2. Open `index.html` (after renaming `index (5).html`).
3. Select the pencil/Edit button.
4. Edit text or HTML.
5. Preview the changes if your editor offers a preview, then commit the changes.
6. Open the hosted site and test desktop and mobile layouts.

For visual styling, repeat the process with `landing.css`.

### Option B — Visual editor
A visual website builder such as Framer or Webflow can help you design a new marketing page without manually writing every line of HTML and CSS. However, it is not automatically connected to this repository. You would need to publish it separately or export/recreate the design in the repository, and keep the link to the existing `app.html` application working.

For a simple first-party site that stays in the same GitHub repository, editing the existing HTML and CSS is usually the least complicated route.

### Option C — VS Code or an AI coding assistant
1. Download or clone the repository.
2. Open the project folder in VS Code.
3. Edit `index.html` and `landing.css`.
4. Preview with a local web server.
5. Upload/commit the changed files to GitHub.

You can ask an AI coding assistant to change only the landing page and `landing.css`, and explicitly tell it not to modify `app.html` or the `js/` directory.

## Safe editing rules

- Keep the filenames and relative links consistent.
- Keep the `app.html` link working.
- Keep `help.html` and `legal.html` links valid.
- Do not delete the CSS class names used by the HTML unless you update the CSS too.
- Check the page at both phone and desktop widths.
- Keep prototype limitations visible; do not imply that illustrative layers are verified data.
- Make a GitHub commit before major redesigns so you can roll back if needed.
