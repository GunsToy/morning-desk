# Graph Report - morning-desk  (2026-12-09)

## Corpus Check
- 29 files · ~28,341 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 7 file(s) not represented in the graph (top: (none) 4, .woff2 2, .css 1)

## Summary
- 382 nodes · 592 edges · 23 communities (20 shown, 3 thin omitted)
- Extraction: 94% EXTRACTED · 6% INFERRED · 0% AMBIGUOUS · INFERRED: 36 edges (avg confidence: 0.86)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a8610799`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Design System: Morning Desk
- Solar Provider Adapters
- Dashboard Front-end
- HTTP Server Routes
- Config Store and Profiles
- Sessions and Passwords
- Product Principles
- Docker Compose Service
- CI Test Workflow
- Design System: Morning Desk
- Package Manifest
- Typography
- Proxmox Installer
- Installers and Update Timer
- Desk Illustration
- Poodle Photo
- Settings Illustration
- Nightly Self-Update
- Container Entrypoint
- Sign-in page
- Morning Desk dashboard page
- Direction contract
- Solar Flow Diagram (signature)

## God Nodes (most connected - your core abstractions)
1. `Morning Desk` - 19 edges
2. `Design System: Morning Desk` - 18 edges
3. `loadAll()` - 12 edges
4. `Morning Desk dashboard page` - 11 edges
5. `Design System: Morning Desk` - 10 edges
6. `Components` - 10 edges
7. `morning-desk` - 9 edges
8. `Sign-in page` - 9 edges
9. `esc()` - 8 edges
10. `Typography` - 8 edges

## Surprising Connections (you probably didn't know these)
- `Do:` --references--> `icon()`  [INFERRED]
  morning-desk/DESIGN.md → morning-desk/public/app.js
- `Icons` --references--> `icon()`  [INFERRED]
  morning-desk/DESIGN.md → morning-desk/public/app.js
- `form` --implements--> `Remember me (90-day sign-in)`  [INFERRED]
  morning-desk/public/login.js → README.md
- `login.js script` --shares_data_with--> `form`  [INFERRED]
  public/login.html → morning-desk/public/login.js
- `Direction contract` --semantically_similar_to--> `Creative North Star: A Room of Poodle House`  [INFERRED] [semantically similar]
  morning-desk/.impeccable/surfaces/public-index-html.md → DESIGN.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Always-on glance surface principles** — product_glanceable, product_light_on_hardware, design_night_layer_rule, design_tabular_readout_rule [INFERRED 0.75]
- **Poodle House shared identity and sign-in** — _impeccable_surfaces_public_index_html_poodle_house_theme, readme_sso_poodle_house, public_login_sso_button, design_room_of_poodle_house [INFERRED 0.85]
- **Solar power flow display** — design_solar_flow_diagram, design_three_paths_rule, public_index_solar_diagram, readme_solar_providers [INFERRED 0.85]

## Communities (23 total, 3 thin omitted)

### Community 0 - "Design System: Morning Desk"
Cohesion: 0.15
Nodes (14): Buttons, Cards / containers, Cards / Containers, Chips, Components, Tonal elevation and shadow vocabulary, Icons, Inputs / fields (+6 more)

### Community 1 - "Solar Provider Adapters"
Cohesion: 0.07
Nodes (45): applyFields(), DEFAULT_MAX, describeSettings(), FETCH_TIMEOUT_MS, FLOW_KEYS, keepPreviousFlow(), numberOrNull(), publicSchema() (+37 more)

### Community 2 - "Dashboard Front-end"
Cohesion: 0.10
Nodes (40): api(), batteryRuntime(), blankProfile(), clockTime(), codeMap, dialog, energy(), esc() (+32 more)

### Community 3 - "HTTP Server Routes"
Cohesion: 0.10
Nodes (22): app, applyLogin(), canEdit(), decode(), decodeEntities(), __dirname, httpError(), isAdmin() (+14 more)

### Community 4 - "Config Store and Profiles"
Cohesion: 0.07
Nodes (25): ADMIN_USERNAME, applyProfileInput(), applySolarInput(), blankProfile(), claimSsoUser(), cleanLogin(), cleanProfile(), cleanSession() (+17 more)

### Community 5 - "Sessions and Passwords"
Cohesion: 0.10
Nodes (17): COOKIE_NAME, createSession(), destroySession(), DUMMY_RECORD, failures, hashPassword(), hashToken(), MAX_SESSIONS_PER_SIGN_IN (+9 more)

### Community 6 - "Product Principles"
Cohesion: 0.07
Nodes (28): Capabilities and Constraints, Data sources (Growatt, Open-Meteo, RSS, Sky News), Evidence on Hand, Operating Context, Platform, Product, Product Principles, Product Purpose (+20 more)

### Community 7 - "Docker Compose Service"
Cohesion: 0.12
Nodes (15): interval, retries, start_period, test, timeout, build, container_name, environment (+7 more)

### Community 8 - "CI Test Workflow"
Cohesion: 0.13
Nodes (14): jobs, test, name, permissions, contents, run, uses, with (+6 more)

### Community 9 - "Design System: Morning Desk"
Cohesion: 0.12
Nodes (15): Colors, Design System: Morning Desk, Do:, Do's and Don'ts, Don't:, Elevation & Depth, Named Rules, Named Rules (+7 more)

### Community 10 - "Package Manifest"
Cohesion: 0.20
Nodes (10): dependencies, express@^5.1.0, name, private, scripts, start, test, type (+2 more)

### Community 11 - "Typography"
Cohesion: 0.22
Nodes (9): Desk poodle brand mark (desk.png), Assets, Hierarchy, Named Rules, Typography, Figtree font (Figtree Project Authors, 2022), SIL Open Font License 1.1 (Figtree), SIL Open Font License 1.1 (Marcellus) (+1 more)

### Community 12 - "Proxmox Installer"
Cohesion: 0.42
Nodes (7): ensure_template(), log(), next_ctid(), prompt_ip(), prompt_settings(), select_storage(), install-proxmox.sh script

### Community 14 - "Desk Illustration"
Cohesion: 0.67
Nodes (4): Desk Illustration (Poodle Mascot with Laptop), Laptop with Text Lines, Gold/Green/White Palette, White Poodle Mascot

### Community 15 - "Poodle Photo"
Cohesion: 0.67
Nodes (4): Black Poodle, Poodle Photo (two standard poodles), Warm Neutral Interior Setting, White Standard Poodle

### Community 16 - "Settings Illustration"
Cohesion: 0.67
Nodes (4): Gold/Green Brand Palette, Gold Gear Icon, Settings Illustration (poodle + gear), White Poodle Mascot

### Community 19 - "Sign-in page"
Cohesion: 0.20
Nodes (9): Lucide icons via icon() helper, Sign-in, form, login.js script, Photo column with plaque (poodle.jpg), Sign-in page, SSO_ERRORS, status (+1 more)

### Community 20 - "Morning Desk dashboard page"
Cohesion: 0.22
Nodes (10): app.js script, Morning Desk dashboard page, News stack, Your password section, Settings dialog form, Sky News live panel, styles.css stylesheet, Weather card (+2 more)

### Community 21 - "Direction contract"
Cohesion: 0.25
Nodes (6): First viewport layout, Poodle House theme (tokens.css), Morning Desk dashboard and sign-in surface, Layout, Direction contract, Morning Desk dashboard and sign-in

### Community 22 - "Solar Flow Diagram (signature)"
Cohesion: 0.33
Nodes (3): Colour palette (four greens, cream, gold), Solar Flow Diagram (signature), Solar flow diagram panel

## Knowledge Gaps
- **11 isolated node(s):** `News stack`, `Your password section`, `Sky News live panel`, `Weather card`, `Photo column with plaque (poodle.jpg)` (+6 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 149 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **3 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `icon()` connect `Dashboard Front-end` to `Design System: Morning Desk`, `Design System: Morning Desk`?**
  _High betweenness centrality (0.064) - this node is a cross-community bridge._
- **What connects `News stack`, `Your password section`, `Sky News live panel` to the rest of the system?**
  _11 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Solar Provider Adapters` be split into smaller, more focused modules?**
  _Cohesion score 0.0677555958862674 - nodes in this community are weakly interconnected._
- **Why does `Components` connect `Design System: Morning Desk` to `Design System: Morning Desk`, `Sign-in page`?**
  _High betweenness centrality (0.063) - this node is a cross-community bridge._
- **Should `Dashboard Front-end` be split into smaller, more focused modules?**
  _Cohesion score 0.10452961672473868 - nodes in this community are weakly interconnected._
- **Why does `Icons` connect `Design System: Morning Desk` to `Dashboard Front-end`?**
  _High betweenness centrality (0.055) - this node is a cross-community bridge._
- **Should `HTTP Server Routes` be split into smaller, more focused modules?**
  _Cohesion score 0.09655172413793103 - nodes in this community are weakly interconnected._