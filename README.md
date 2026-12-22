# SITE.Z

**A preliminary site-intelligence and feasibility-analysis prototype for the built environment.**

SITE.Z is an early-stage web application exploring how geographic, terrain, climate and surrounding-site information can be brought together to support initial site investigations by architects, engineers, surveyors and related built-environment professionals.

> **Important:** SITE.Z is a screening and exploration tool. It is not a substitute for a land survey, geotechnical investigation, official hazard assessment, engineering design or advice from an appropriately registered professional.

## Current prototype

The current repository contains a browser-based application and a separate landing page.

Current prototype capabilities include:
- Search for a place or address and inspect it on an interactive map.
- Draw a site boundary and undertake basic distance and area measurements.
- Explore terrain and elevation-derived information.
- View selected climate and weather indicators.
- Inspect mapped surroundings such as buildings, roads, paths and vegetation where public map data is available.
- Generate sections and inspect selected information in a 3D view.
- Export selected outputs.

The availability and accuracy of individual features depend on their underlying data services and coverage.

## Project structure

- `index.html` — public landing page (rename the existing `index (5).html` to this name).
- `app.html` — main SITE.Z application.
- `help.html` — user guidance, data sources and limitations.
- `legal.html` — prototype privacy, terms and contact information.
- `landing.css` — styling shared by the landing and help pages.
- `styles.css` — application styling.
- `js/` — JavaScript modules used by the application.

## Running the prototype

The project is a static web application. For local testing:

1. Download or clone the repository.
2. Keep the folder structure intact, including the `js/` directory.
3. Open the project through a local static web server where possible. Some browser features and external data requests may not work reliably when opening HTML files directly from the file system.
4. Open `index.html` for the landing page or `app.html` for the application.

For a simple local server, if Python is installed, run this command from the project folder:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000` in your browser.

## Data sources and limitations

The prototype currently relies on third-party public services and datasets, including services associated with OpenStreetMap, Open-Meteo, Esri map tiles and OpenTopoMap. Refer to `help.html` for the current source descriptions and known limitations.

Data coverage, resolution, update frequency, request limits and permitted uses vary by provider. Check each provider's current terms, attribution requirements and commercial-use conditions before using SITE.Z commercially.

Some planned or illustrative layers are not yet backed by authoritative local datasets. They must not be interpreted as verified site conditions.

## Development principles

As the prototype develops:

- Distinguish measured, authoritative, modelled, estimated and illustrative information.
- Display the source, date, resolution and limitations of important datasets wherever practical.
- Avoid presenting screening outputs as certified engineering or safety assessments.
- Preserve working features when refactoring the application.
- Test changes against the existing application before replacing production files.
- Review third-party API terms, attribution and commercial licensing before a public commercial release.

## Roadmap under consideration

Potential future development areas include:
- Better-resolution terrain and locally authoritative South African datasets.
- Improved site-boundary, measurement and reporting workflows.
- More robust environmental and infrastructure analysis.
- Import and geographic positioning of CAD/BIM models.
- Interoperability with formats such as IFC and other industry-standard exchange formats.
- More detailed infrastructure workflows for roads, rail, bridges, pipelines and related projects.

These are development possibilities, not claims that the current prototype already supports them.

## Contributing and feedback

SITE.Z is an evolving prototype. Feedback should identify the browser/device used, the page or feature involved, the steps that caused the issue and any relevant error message or screenshot.

## Licence

See the repository's `LICENSE` file for the applicable licence. If the licence does not cover a third-party dataset, map tile, API or library, that provider's terms still apply.
