# NOTICE — attribution and licensing

## Original work

This repository is a derivative of the **HK-Green-15** project:

- Upstream repository: https://github.com/TANACHAT007/hk-green-15
- Upstream live site: https://tanachat007.github.io/hk-green-15/
- Original author/owner: the HK-Green-15 project (GitHub user `TANACHAT007`)

The original design, 3D models, firmware binary, screen build (WASM), documents, images,
videos and Thai copy originate from that project and remain the property of their authors.

## What this repository adds (v2)

- `server.py` — a reference backend implementing the documented `/api/*` and `/events` contract
- Server-side persistence for the batch log (`data/batches.json`)
- `backup.html` — local data export/import
- `offline.html`, `404.html`, expanded `sw.js`
- SEO / social metadata, `robots.txt`, `sitemap.xml`, `_headers`
- Accessibility and print styles
- `?sim=1` / `?real=1` runtime override
- Two missing gallery images restored from existing renders
- Documentation (`README.md`, this file)

These additions are released under the MIT licence (see `LICENSE`).

## Licensing caution

The upstream repository **does not contain a licence file**. Under default copyright,
that means “all rights reserved” — the original code and assets are not automatically
free to redistribute.

If you intend to publish, sell, or use this project beyond private study, you should:

1. Contact the original author and obtain permission or a licence, and/or
2. Replace the original assets with your own.

This notice is informational, not legal advice.
