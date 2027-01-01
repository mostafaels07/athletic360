# Athlete 360°

Website (`index.html`) and mobile web app (`app/index.html`), served with GitHub Pages.

- Website: https://mostafaels07.github.io/athletic360/
- App: https://mostafaels07.github.io/athletic360/app/

The pages are built by `site-src/build.py`; the platform is in `platform/`.

**Publishing.** GitHub Pages serves every file on the `gh-pages` branch, so that branch holds only the public files, never
all of `main`: `python3 site-src/public_files.py make main` makes the next version and prints its id, and
`python3 site-src/public_files.py check` fails if anything else can be downloaded. A new page has to be added to its list.

Search engines are blocked (`noindex` + `robots.txt`) until launch.
