---
name: BMI Stooring System
description: Surat Perintah Kerja driven fleet maintenance for BMI, on desktop web and an Android field app. Palette: Petrol Complement (DEC-84).
colors:
  brand-red: "#AD2713"
  brand-red-deep: "#8A1D0C"
  brand-gold: "#C09D11"
  gold-light: "#F2D98A"
  petrol: "#1F4E5F"
  ink: "#14262E"
  ink-raised: "#1F3640"
  stone: "#CBD5DA"
  stone-muted: "#93A4AC"
  text: "#1F2937"
  text-muted: "#4B5563"
  text-subtle: "#6B7280"
  border-strong: "#9CA3AF"
  border: "#E5E7EB"
  divider: "#F3F4F6"
  page: "#EEF3F5"
  surface: "#FFFFFF"
  mist: "#E6EFF1"
  mist-light: "#F0F5F6"
  frost: "#F7FAFB"
  steel-edge: "#A9BEC5"
  success: "#15803D"
  success-bg: "#DCFCE7"
  success-text: "#14532D"
  warning: "#B45309"
  warning-bg: "#FEF3C7"
  warning-text: "#78350F"
  danger: "#B91C1C"
  danger-bg: "#FEE2E2"
  danger-tint: "#FEF2F2"
  danger-text: "#7F1D1D"
  info-bg: "#DCEBEF"
  info-text: "#1F4E5F"
  neutral-pill-text: "#374151"
typography:
  headline:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.2
  title:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.3
  metric:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.2
    fontFeature: "tnum"
  body:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  body-mobile:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: "14px"
  md: "22px"
  lg: "30px"
  pill: "999px"
spacing:
  xxs: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  page: "22px"
components:
  button-primary:
    backgroundColor: "{colors.brand-red}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.brand-red-deep}"
    textColor: "{colors.surface}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  button-secondary-hover:
    backgroundColor: "{colors.mist}"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.danger}"
    rounded: "{rounded.pill}"
    padding: "8px 14px"
  button-danger-hover:
    backgroundColor: "{colors.danger-tint}"
  button-mobile:
    backgroundColor: "{colors.brand-red}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    height: "48px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "7px 8px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "14px"
  card-mobile:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.md}"
    padding: "14px"
  pill-success:
    backgroundColor: "{colors.success-bg}"
    textColor: "{colors.success-text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  pill-warning:
    backgroundColor: "{colors.warning-bg}"
    textColor: "{colors.warning-text}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  pill-danger:
    backgroundColor: "{colors.danger-bg}"
    textColor: "{colors.danger-text}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  pill-info:
    backgroundColor: "{colors.info-bg}"
    textColor: "{colors.info-text}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  pill-neutral:
    backgroundColor: "{colors.border}"
    textColor: "{colors.neutral-pill-text}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  nav-sidebar:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.stone}"
    width: "200px"
  nav-sidebar-collapsed:
    backgroundColor: "{colors.ink}"
    width: "64px"
  nav-item-active:
    backgroundColor: "{colors.brand-red}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    padding: "9px 10px"
  nav-item-hover:
    backgroundColor: "{colors.ink-raised}"
    textColor: "{colors.surface}"
  row-selected:
    backgroundColor: "{colors.mist}"
  row-hover:
    backgroundColor: "{colors.mist-light}"
---

# Design System: BMI Stooring System

## Overview

> This file writes down, as tokens and rules, the design drawn in `Design Artifact/` (start at `Design Artifact/index.html`). The artboards are the visual target of the end product (DEC-96): build every screen to look like its artboard. Where this file and an artboard differ, the artboard wins and this file is corrected.

**Creative North Star: "The Workshop Logbook"**

BMI Stooring System looks like a well-kept workshop logbook: dense, ruled, legible at a glance, and every entry signed. Pages are white sheets on a pale page, divided by thin rules rather than boxes inside boxes. Information sits in label and value pairs, tables with one fact per column, and step cards in the order the work happens. The BMI red is the ink of authority. It marks the one action that moves the work forward, the page you are on, and the stamp that makes a decision official. A deep petrol, the complement of that red, is the second ink: it frames every screen, marks information and links, and colors the navigation icons. Everything else stays in quiet cool greys and the pale mist of a logbook page.

The system is built for Operate mode. Office staff scan Surat Perintah Kerja, stock and approvals on desktop all day; drivers, field coordinators and mechanics use an Android phone outdoors, in sunlight, sometimes with gloves. Density is high on desktop (13 px body, compact rows) and generous on the phone (15 px body, 48 px targets). The brand lives in precise details: the red stamp, the logo in its white circle, tabular numerals, and friendly round shapes (circular icons, pill buttons, round step markers) that keep a dense tool approachable. The main screen comes first: one raised white sheet holds the whole page, and navigation floats beside it as a slim capsule (DEC-94).

Motion only confirms what the user just did or explains a change of state. There is one authored moment: when an approver approves, the stamp is pressed into the box with the time.

**Key Characteristics:**
- A floating white rail capsule of circular icons beside one raised white main sheet on a cool pale page; the main sheet holds header, tabs and content.
- Two inks: BMI red for authority, petrol for information; they never swap roles.
- One red action per region; status carries its own text and soft tint.
- Round and friendly: circles for icons, avatars, step markers and photo thumbnails; pills for buttons, tabs and statuses.
- Soft lift only for the two floating layers (rail and main sheet) and for dialogs; cards inside the sheet stay flat.
- Label and value rows, one fact per table column, tabular numerals.
- Outline icons beside text labels, never alone (except the collapsed rail and round icon buttons, which carry a tooltip).
- Every decision ends in a visible stamp: who, which role, when.

## Colors

Petrol Complement: one brand red and its complement, a deep petrol, over cool neutrals, with soft tints that belong only to status.

### Primary
- **BMI Ledger Red** (brand-red): the primary action of a region, the active navigation item, the active tab underline, focus rings, links, the approval stamp border and the step badge numbers. Taken from the BMI logo. White text on it reaches 6.8:1.
- **Oxblood Seal** (brand-red-deep): hover and pressed state of primary actions and an approved button.

### Secondary
- **Harbour Petrol** (petrol): the complement of BMI red (OKLCH hue about 225 against 31). In-text links, info and In Progress pills (as text on a pale petrol tint), the module icons on step cards and the SPK designer, the Settings icon tiles, and the first series of any chart in Reports. Never used for the primary action or for an error.
- **Logo Gold** (brand-gold): an accent from the logo, allowed only on dark surfaces (ink header, sidebar). It fails contrast on white (2.6:1) and is never text or a thin line on a light surface.
- **Straw Highlight** (gold-light): text selection and the focus ring on dark surfaces.

### Neutral
- **Petrol Ink** (ink): the web sidebar, the mobile header and the dialog scrim (at 55%). The frame of every screen; white text on it is 15.6:1.
- **Raised Petrol** (ink-raised): hover on dark navigation.
- **Fog** (stone) and **Muted Fog** (stone-muted): text on the dark navigation, and the quieter collapse control.
- **Graphite** (text): main text and headings.
- **Slate Note** (text-muted): secondary text, table headers, hints. The default for anything that is not the main value.
- **Faint Slate** (text-subtle): the lightest grey allowed for text (4.8:1 on white).
- **Pencil Line** (border-strong): input and secondary button borders, dashed stamp outline before a decision.
- **Hairline** (border): card borders, table header rules, neutral pills.
- **Ruled Line** (divider): row rules inside cards and tables.
- **Page** (page): the background behind working sheets. **Sheet** (surface): cards, inputs, tables.
- **Logbook Mist** (mist): selected rows and list items, info panels, Settings icon tiles, secondary button hover.
- **Pale Mist** (mist-light) and **Frost** (frost): row hover, hover on list cards, the stamped box after approval.
- **Steel Edge** (steel-edge): border of a hovered list card.

### Status
Status colors are a separate family from the brand. Each status pairs a soft background with a dark text of the same hue, plus a strong tone for maps and toggles.
- **Pass Green** (success, success-bg, success-text): Active, Valid, Verified, Pass, Normal tyres.
- **Caution Amber** (warning, warning-bg, warning-text): Due soon, Warning, Repair, Pending Approval.
- **Alarm Red** (danger, danger-bg, danger-tint, danger-text): Act now, Expired, Blocked, Rejected, Returned, Fail, destructive buttons.
- **Notice Petrol** (info-bg, info-text): In Progress, Open, version and info pills, in the petrol second ink.
- **Neutral Grey** (border, neutral-pill-text): Draft, Locked, Not required, role chips.

### Named Rules
**The Stamp Ink Rule.** BMI red is for the action that moves the work forward, the place you are, and the stamp of a decision. Never use it for decoration, large fills or status.

**The Second Ink Rule.** Petrol carries information, never authority: links, info states, icons and chart series. It is never a primary button and never an error. Red and petrol never swap roles.

**The Two Reds Rule.** Brand red (#AD2713) and alarm red (#B91C1C) look alike, so they never share a role. Alarm red appears only with a status word or an explicit destructive verb, and destructive buttons are outlined, never filled.

**The Words First Rule.** A status is always written. Color only reinforces the text: pills, tyre maps and toggles all carry their label.

## Typography

**Body Font:** the platform sans (system-ui, with -apple-system and Segoe UI fallbacks). One family for everything.

**Character:** neutral, fast to render on older Android phones, and familiar to users who are not used to smartphones. Hierarchy comes from size and weight, not from a second face.

### Hierarchy
- **Headline** (700, 24px, 1.2): page title, one per page, top left. Mobile header titles use 19 to 20px.
- **Title** (700, 15px, 1.3): card headings and section headings inside a page.
- **Metric** (700, 20px, tabular numerals): counts and amounts on dashboard cards and summaries; 22px on the four summary figures of Inventory (TASK-302).
- **Body** (400, 13px, 1.45): all desktop text, tables, forms. Values that matter are set in 600 or 700, not in a larger size.
- **Body Mobile** (400, 15px, 1.45): all phone text; inputs and primary buttons on the phone use 15 to 16px.
- **Label** (600, 12px): table headers, pills, small buttons, hints under values.

### Named Rules
**The One Face Rule.** The system font carries the whole product. Weight (400, 600, 700) and size steps do the work; no display face, no monospace costume.

**The Counting Rule.** Numbers that are compared or added (quantities, km, Rp, dates in tables) use tabular numerals and stay on one line; dates, SPK numbers, SKUs and plates never wrap.

## Layout

Desktop screens put the main screen first. Navigation is a white rail capsule floating 18 px from the left, top and bottom edges: 72 px wide with 48 px circular icons when collapsed (the default), 240 px with names when expanded, saved per user. The main screen is one white sheet (30 px corners, 22 to 26 px padding) beside it, holding the page header (title, status pills, page actions), the pill tabs and the content; it moves aside when the rail expands (DEC-94). Pages follow a small set of patterns: a list page (header with the primary action, tabs, a filter row, the table), a master-detail page (list left, detail right; selecting never leaves the page), a step screen (context banner, the form, an action bar aligned right), and a form page (cards in data-entry order, a bottom bar with Cancel, Save draft, main action).

Grids are two columns of roughly 1.6 to 1 (work on the left, context and rules on the right) or three equal columns for Settings and summaries. Spacing steps are 4, 6, 8, 12 and 16 px, with 22 px for page padding; related fields sit 8 to 12 px apart, separate cards 12 to 14 px.

Mobile screens are 390 by 844 px: a light header with the logo circle, role and title, a single column of white cards with 16 px side padding, and a rounded bottom bar of four or five circular destinations. A module looks the same on the phone as on the web, in one column. One task per screen; the primary action is full width at the bottom of the content.

### Named Rules
**The One Fact Per Column Rule.** Each data item has its own sortable column; never two items in one cell or two lines of different facts.

## Elevation & Depth

Flat inside, lifted outside. The two layers that float over the pale page, the rail capsule and the main sheet, carry one soft lift; everything inside the main sheet is flat and separated by tint (Frost cards) and hairlines. Dialogs float above both.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 12px 32px rgba(20,38,46,.10), 0 2px 6px rgba(20,38,46,.06)`): the rail capsule and the main sheet only (DEC-94).
- **Dialog lift** (`box-shadow: 0 10px 30px rgba(0,0,0,.25)`): dialogs over the 55% petrol-ink scrim (Cancel SPK, Void, Deactivate, Scrap, Worn out).
- **Panel lift** (`box-shadow: 0 8px 24px rgba(0,0,0,.12)`): side panels such as the column chooser.

### Named Rules
**The Flat Sheet Rule.** Cards inside the main sheet never carry a resting shadow and are never nested inside another card. If a region needs separation, use a rule or a mist tint.

## Shapes

Round and friendly (DEC-94). Circles carry identity and state: navigation icons, the logo, avatars, icon buttons, step markers, photo thumbnails and status dots are circles. Buttons, tabs, chips, search fields and statuses are pills (fully round). Inputs and selects use 14px corners, cards 22px, side panels and dialogs 26px, the main sheet 30px and the phone frame 44px. Print documents (SPK document, invoice) stay square. Borders are 1px hairlines. The stamp box is dashed before a decision and becomes a solid 2px red line once stamped. The chassis map is drawn from data: rails and axles as plain bars, tyres as rounded rectangles colored by status, with a dashed outline for Act now.

**The No Stripe Rule.** No thick colored border on one side of a card, list item or alert. Emphasis comes from a tint, a pill or the step badge.

## Components

### Buttons
Firm and tidy: one filled red button per region, everything else outlined.
- **Shape:** pill (fully round); 9px 18px padding on desktop, at least 48px tall on the phone. Icon-only buttons are 40px circles with a tooltip.
- **Primary:** BMI Ledger Red with white 600 text. Hover and pressed turn Oxblood Seal; pressing nudges the button down 1px and scales it to 98%.
- **Secondary:** white with a Pencil Line border and Graphite text; hover fills with Logbook Mist.
- **Danger:** outlined in alarm red with red text and an explicit verb (Cancel SPK, Void reading, Deactivate part); hover fills with the danger tint. Never filled.
- **Icon buttons:** Add and Back carry a 16px plus or arrow icon before the word; the label stays on one line.
- **Focus:** a 2px brand-red ring offset by 2px.

### Chips and Pills
- **Status pill:** fully round, 12px 600 text, soft status background with dark same-hue text. Always contains the status word.
- **Urgency / SPK priority pill:** the SPK's priority (urgency) label is shown as a status pill that always carries its text label (The Words First Rule; status is never colour alone). Map the four priorities onto the existing pills: **Urgent** → `pill-danger` (red) with the word "Urgent"; **High** → `pill-warning` (amber) with "High"; **Normal** → `pill-info` (petrol) with "Normal"; **Low** → `pill-neutral` with "Low". Alarm red on the Urgent pill still appears only beside its status word (The Two Reds Rule).
- **Module chip (SPK designer):** white, Pencil Line border, 8px corners, the module icon in Harbour Petrol beside its name and a one-line description; hover shows a red border and a grab cursor.

### Cards / Containers
- **Corner Style:** 22px (desktop and mobile).
- **Background:** Frost tint inside the white main sheet; white with a 1px Hairline when a card holds a form or table.
- **Shadow Strategy:** none at rest (see Elevation & Depth).
- **Internal Padding:** 16 to 18px; rows inside use Ruled Line dividers and 9px vertical padding.
- **Panels:** info panels in Logbook Mist, warnings in amber, errors in red tint, all 18px corners with 10 to 14px padding and no border; each starts with a round icon.

### Inputs / Fields
- **Style:** white, 1px Pencil Line border, 14px corners (search fields are pills), 9px 14px padding, 13px text (15px on the phone, full width). Labels sit above the field in 600. Pass/Fail and Good/Repair/Replace choices are 44px circles.
- **Hover / Focus:** the border darkens on hover; focus shows a 2px brand-red outline and red border.
- **Disabled:** grey divider background with muted text.
- **Checkboxes and radios:** native controls tinted brand red.

### Navigation
- **Rail (collapsed, default):** a white capsule (36px corners, Float lift) 18px from the left, top and bottom. At the top the BMI logo in a 52px white circle (multiply blend, so its white ground melts into the rail); then one 48px circle per item with an 18px petrol outline icon, the name as a tooltip, and the waiting count as a small red badge on the circle's corner; the active item is a filled BMI red circle with a white icon. At the foot the expand button (40px circle) and the user's initials in a mist circle.
- **Rail (expanded):** the same capsule widens to 240px; items become pills with icon, name and count at the right edge; the logo circle gains "BMI Stooring System" beside it. Saved per user; the menu always follows the capabilities in GET /me (NAV-9).
- **Tabs:** a pill group inside the main sheet, under the page header: Mist ground, the active tab a white pill with red bold text and a soft lift; counts as small red pills. Tabs never sit in a separate bar.
- **Mobile bottom bar:** white with 28px top corners, four or five 46px circular destinations; the active one is a filled red circle.

### Step Card
The heart of a Surat Perintah Kerja. One card per step, in order: the module icon and "n Module" title, a status pill, who submitted or is assigned, and the step action. The step waiting for the current user has a brand-red 2px border (`.stepcard.mine`, `--brand-red`) and pulses twice when the SPK opens; with reduced motion the pulse is off. Locked steps say what they wait for. The banner above the step screen shows the module icon in the alarm-red tint (`circle-ic r`) as the artboards do; the step card's module icon stays Harbour Petrol (DEC-96).

### Workflow Composer (Plan A, DEC-184)

The composer (`CreateSPK` Flow, `WorkflowComposerList` List and `GatewayCondition` editor; REQ-SPK-018 to REQ-SPK-023, §5.44) reuses the existing tokens: Plan A introduces no new colour, type, spacing, radius, shadow or motion token.

- **Flow cards are simple at rest.** A step card shows its step number/label, module icon, Title, executor/assignee summary and only the applicable text badges `START`, `VERIFY FIRST`, `OPTIONAL`, `SHARED` and `JOIN AND|XOR|OR` / `SPLIT AND|XOR|OR` on the existing card surface; no general-setting field sits inline. Detail opens in an overlay (existing card, input and pill styles; brand-red 2px focus ring) above the cards and moves no node or edge.
- **Gateways are diamonds** labelled with their kind (`AND`, `XOR` or `OR`, split or join); they carry no step card, executor or work-time content. Branch and gateway states are written as words (`ACTIVE`, `NOT TAKEN`, `Locked`, `Pending`, `Needs_Decision`, `Done`), never colour alone.
- **List rows** use the existing ruled rows and status pills with the same badges; display-only row drag and the dependency-chip editors follow §5.44.
- **Motion** follows the existing reduced-motion rule: the hover/focus/tap overlay opens without moving layout, and auto-layout jumps directly under `prefers-reduced-motion: reduce`. No new token is added to `_kit` or to this file.

### SPK Targets (Plan B, DEC-185)

The target selector, target label and target master (`CreateSPK`, `SPKList`, `SPKDetail`, `SPKDocument`, `SettingsTargets`; REQ-SPK-024 to REQ-SPK-029, §5.45) reuse the existing tokens: Plan B introduces no new colour, type, spacing, radius, shadow or motion token.

- **Target type and picker.** On `CreateSPK` the target is one choice of exactly `Vehicle`, `Warehouse`, `Pool` or `Workshop` (no `Other`, no free text). The type selector uses the existing field style; the picker lists only active rows of the chosen kind (Vehicle: plate and class; Warehouse, Pool or Workshop: code and name) and carries the active-only hint with a `Manage targets` link to SettingsTargets. A target already named by an SPK keeps its label when it is deactivated.
- **Target label.** The list column, detail header, step banner and approval previews show the plate (and class where shown) for a Vehicle target, and the target type, code and name for another kind (C-55). The SPK document prints the target header in the summary slot the vehicle plate and class occupied: plate and class for a Vehicle target; type, code and name for a Warehouse, Pool or Workshop target. A new completed document carries template **v4** in the footer; stored v1–v3 snapshots stay readable.
- **Vehicle-only facts.** Odometer, vehicle downtime and status, the workshop flag, the part-age card and the placement block show only for a Vehicle target. A Warehouse, Pool or Workshop SPK shows none of them and generates no billing invoice in R1 (billing invoices stay Vehicle-only, ruling R36). Its completion Evidence card still shows each step's photos and uploaded invoice images on every target (REQ-APR-009, REQ-STK-009, REQ-MEC-003: these invoice images are step evidence, not a billing invoice); it has no placement snapshot.
- **Target master (`SettingsTargets`).** A list with search, kind and active filters and columns for kind, code, name, address, geopoint, PIC, vendor and status; the selected row opens a side panel with `Edit target` and `Deactivate` (active) or `Activate` (inactive). `New target` and `Edit target` use the existing form card and field styles, with kind limited to Warehouse, Pool or Workshop (a Vehicle stays in Vehicles) and the vendor link optional for a Workshop only. The deactivate dialog (`role="alertdialog"`) lists the open SPKs naming the target and states that the target is never deleted. Active and Inactive use the existing status pills; write controls show only for `targets.manage`, the master is read-only for `targets.read`.
- **Permissions and menu.** `targets.manage` and `targets.read` are capability codes of PRD §2.4; the Settings item shows for either. Buttons follow `allowedActions`, never the role name.
- **No new tokens.** Colours, type, spacing, radii, status pills and the outlined danger button for `Deactivate` are the existing system. Plan B evidence is `docs/superpowers/plans/evidence/2026-12-19-b-*.png`.

### Multi-warehouse stock and Stock Transfer (Plan C, DEC-186, DEC-187)

The per-warehouse ledger and the Stock Transfer screens (`Inventory`, `GoodsReceipts`, `GoodsReceiptForm`, `GoodsReceiptDetail`, `GRCorrection`, `StockCard`, `StockCardExport`, `StockOpname`, `StockOpnameReturned`, `OpeningBalance`, `ReceiveTyres`, the Tyres screens, `Retread*`, `ReportsInventory`, `PartDetail`, `PartEdit`, `AddPart`, `PartDeactivate`, `SettingsTargets`, `Stock`, `StockLotPicker`, `DashboardWarehouse`, `CompletionReview`, `StockTransfers`, `StockTransfer`; REQ-INV-015 to REQ-INV-026, §5.46/§5.47) reuse the existing tokens. Plan C introduces no new colour, type, spacing, radius, shadow or motion token; `_kit` is unchanged.

- **Warehouse selector / required field.** Screens that show stock, a card, a receipt, an issue, an opname, an opening balance or tyres carry the existing field style as a warehouse selector: only the warehouses assigned to the signed-in Warehouse Manager (all active Warehouse targets for the System Admin), one warehouse at a time, starting on the main warehouse when listed. A document (Goods Receipt, Stock opname, Opening balance, Receive tyres) shows it as a required header field; `Stock` shows `Source warehouse: <code> — <name>` read-only from step config. The selector is never a merged balance: summary cards, the stock table, running balances, averages, reorder points, racks and totals are the selected warehouse's only.
- **Warehouse on the ledger.** `StockCard` and the mini stock card on `Inventory` carry a Warehouse column on every row and a note naming the warehouse; `PartDetail` heads its stock card `Part in <code> · <name>` and `PartEdit` labels its reorder point and rack `(this warehouse)`. `AddPart` has no stock, reorder or rack field. `PartDeactivate` lists the warehouses still holding stock with quantities and keeps Deactivate disabled.
- **Tyres and reports.** Tyre screens carry the warehouse selector and owning-warehouse label; an In Transit tyre on a Stock Transfer is shown with the existing info pill and is counted in no warehouse's In Stock. A Part Purchase-created tyre with no owning warehouse (`warehouse_id` NULL) requires choosing an active Warehouse target when demounted to ANY in-warehouse condition — Needs_Retread, Worn_Out or Back to stock (In_Stock) — and the same action saves `warehouse_id` with the chosen status (R53); the chosen warehouse's Tyres tab, status cards, tyre counts and pickers then resolve it. The same active-Warehouse chooser is shown for a still-Issued unowned tyre in the `CancelSPK` dialog and the `CompletionReview` decision card. `ReportsInventory` adds the warehouse filter before the period and shows the warehouse on each row; `DashboardWarehouse` names the warehouse on each low-stock row.
- **SettingsTargets.** The main warehouse row and its selected panel show the existing green `Main warehouse` badge beside Active; another active Warehouse row carries `Set as main warehouse` and the selected Warehouse panel shows the `Warehouse Managers` checklist (`warehouse_users`) with the existing ruled table and checkboxes. Both are System-Admin-only and hidden for the Planner holding `targets.manage`. The Plan B ordinary confirmation is preserved as `SettingsTargetsDeactivate` (open-SPK list, Deactivate target button; shown for an active target with no blocker). A blocked Warehouse target opens the SEPARATE variant `SettingsTargetsDeactivateBlocked`: the existing `note bad` with `WAREHOUSE_DEACTIVATE_BLOCKED` (409), a ruled table of blockers and no Deactivate button (I9). The selected WH-JKT-01 (main, holding stock) links to the blocked dialog; both states stay reachable from the page.
- **Stock Transfers list (`inventory/StockTransfer.html#StockTransfers`).** The Inventory tabs gain `Stock transfers`. The list uses the existing summary cards, the existing filters (`Warehouse involved`, status, search), and a fixed-layout ruled table with columns Transfer, SPK, Source warehouse, Destination warehouse, Lines, Status, In Transit, Dispatched, Received; status pills `Draft`/`Cancelled` neutral, `Sent`/`Received` info, `In Transit` warn, `Closed` ok. The In Transit total is derived; a note repeats that it is in neither warehouse's on-hand. No approval action is drawn.
- **Stock Transfer step (`steps/StockTransfer.html#StockTransfer`).** Five states use the existing step banner and cards: Planner selection (SPK Draft/Rejected) with destination field and lines table (part/tyre, quantity, source lot or tyre picker, available in the source warehouse, line note); source dispatch (`Sent`, step Open) with read-only source/destination, frozen lines and the primary `Dispatch transfer` at source Warehouse Manager or System Admin; In Transit tracker (`In Transit`, step In Progress) with summary cards per unit, the tracker table and the read-only full-quantity destination receive panel with the primary `Receive transfer`; verify view (`Received`, step Submitted) with the received record, the destination average change, the received lines and the primary `Verify` beside `Return with note`; closed read-only record. The module icon is the existing `swap` arrows. There is no `Approve transfer` button, recall, partial receipt input or transfer approval screen anywhere; the Approver acts only in `CompletionReview`, where the received transfer appears as a step-evidence card (warehouse-target variant added).
- **Evidence.** `docs/superpowers/plans/evidence/2026-12-19-c-*.png`: 33 pages at 1440×900 plus element shots of the new Stock Transfer screens and the System Admin SettingsTargets states, one `GatewayCondition` PNG after its core stock condition-field option became warehouse-scoped (`stock.12.BRK-001.qty_on_hand`, DEC-186), and, from the final-review fix wave, the restored ordinary `SettingsTargetsDeactivate` confirmation (`settings-targets--deactivate-confirmation.png`) with re-rendered `SettingsTargetsDeactivateBlocked` and StockTransfer planner/dispatch/list wording — and, from the R53 follow-up, `placement-replace-1440x900.png` (unowned demount chooser) and `cancel-spk-1440x900.png` with re-captured `completion-review-1440x900.png` and `tyres-1440x900.png` — **47 PNGs in all**, rendered with Playwright against `specs/tools/serve-artifact.mjs` at zero console and request errors. No new token was added to `_kit` or to this file.

### Shared steps across SPKs (Plan D, DEC-188, DEC-189)

The shared-step screens use the existing tokens only (no new colour, type, spacing, radius or shadow): the same main sheet, header with title and status pills, white cards, ruled tables, pills, note blocks, buttons and the floating rail. Visual targets: `Design Artifact/spk/SharedStepComposer.html#SharedStepComposer` (+ `#SharedStepComposerPartPurchase`), `Design Artifact/spk/SharedStepDetail.html#SharedStepDetail` (+ `#SharedStepDetailPartPurchase`, `#SharedStepDetailUnable`), and the new shared-slice state of each module page (`Design Artifact/steps/PartPurchase.html#PartPurchaseShared`, `Stock.html#StockShared`, `Mechanic.html#MechanicShared`, `MechanicExternal.html#MechanicExternalShared`, `DocStep.html#DocStepShared`), linked from `Design Artifact/index.html` (Surat Perintah Kerja section, 26 screens).

- **SharedStepComposer.** One shared settings card for the whole run — module (fixed by the palette entry `Add shared step`, offered only for Part Purchase, Stock, Mechanic Action and DocStep with at least two live SPKs), Title, Executor role(s), Assignee (`Unassigned — the first executor who acts claims the run`), Verified by, Instructions / notes, shared config and, for Stock, the one Source warehouse. Beside it the connected SPK list with one slice card per SPK: its number and target label, slice position (predecessor and successor chips, only nodes of that SPK), its own `Next step opens` (`On_Submit` default / `After_Verified`) and Join/Split mode, and the per-SPK slice requirement panel (Stock: that SPK's planned parts and quantities and, on a Vehicle target only, its planned tyres; Part Purchase variant: parts with target quantities for each SPK and the Warehouse-stock destination with its stock target; Mechanic: team per slice; DocStep: that slice's vehicle document or required target-document items). The `SHARED` badge is shown on the step card and List row with the connected SPK count and per-slice progress. **No Optional toggle, no Skip action, no per-slice title/roles/assignee/verifier/instructions, no second Stock source warehouse, no Purchase Run/Purchase Document/Stock Request tab.**
- **SharedStepDetail.** Header with module, Title, `SHARED`, header status (`Draft`, `In Progress`, `Submitted`, `Closed`, `Cancelled`) and the one run clock (Started, active worked time, Paused, Submitted/Closed; Start/Pause/Resume/Submit shared step on the header only). One card per connected SPK with per-slice status, fulfilment (`Submitted`) and verification stamps, its own evidence or document and its own lines and links (its own Goods Issue number, its own tyres, its own purchase cost), with `Verify` / `Return with note` per slice; a Fulfilled slice shows `Fulfilled — locked`. Shared records sit on the header card: the shared Stock invoice images (`Supplier invoice images`, `shared_step_files`), the shared Part Purchase entries and allocation table with destination rows (target, allocated, remaining target, status), the binding unit price, the Warehouse-stock Draft Goods Receipt link, and the amber `Unallocated — Planner decides` warning row (never part of any SPK cost or Goods Receipt). The partial-unable state shows the declared remainder, the kept fulfilled allocations, `Revise target` and `Close and add residual step…`. The audit list reads `shared_step_events` (actor, time WIB, event, before/after).
- **Shared slice states on the module pages.** Each added state keeps the existing step header pattern and adds the `SHARED` pill and the slice banner (`SPK … · shared slice n of m connected`) with an `Open shared step` link. PartPurchase: only this slice's allocated lines at the binding actual price and its own total, receipt photos and unallocated read-only on the header panel, per-slice Verify/Return. Stock: the one read-only source warehouse, this SPK's parts/actual quantities, the mandatory `Tyres for this SPK` picker (tyre code, serial, size, warehouse · status, pick), `Submit slice and post Goods Issue` with its own Goods Issue number, the shared invoice on the header note, the per-SPK shortfall warning/action, no Stock Request. Mechanic / MechanicExternal: per-slice Team (`Internal` or `External`), this slice's catalog services and read-only prices or vendor/description/free price, per-slice Repair_Photos or invoice image uploader with required-file pill, note, `Submit slice`, per-slice Verify/Return. DocStep: per-slice Vehicle renewal form (number, issue date, `Valid until`, cost, scan/receipt) or per-slice non-vehicle required-document items with one file per item, `Submit slice`, per-slice Verify/Return, no vehicle field/cost on a non-vehicle slice. All added states show the shared run time once and no Optional or Skip control.
- **States and accessibility.** Cards and tables wrap text instead of overflowing at 1440×900; status pills always carry text; buttons keep a text label and outline icon; the composer and detail use the same hover/focus language as the kit and respect reduced motion. The screens were rendered at 1440×900 through `specs/tools/serve-artifact.mjs` with the primary Playwright (11 pages: 0 console, page or request errors).
- **Evidence.** `docs/superpowers/plans/evidence/2026-12-19-d-*.png`: shared-step composer, composer Part Purchase variant, shared-step detail, detail Part Purchase variant, detail partial-unable variant, shared state of PartPurchase, Stock, Mechanic, MechanicExternal, DocStep, and the index with the new links.
### Driver Call to the workshop (Plan E, DEC-190)

The Driver Call screens use the existing tokens only (no new colour, type, spacing, radius or shadow): the same main sheet, header with title and status pills, white cards, pills, note blocks, buttons, map-placeholder gradient and floating rail; the mobile artboard uses the existing 320 px `.phone` frame inside the mobile canvas. Visual targets: `Design Artifact/steps/DriverCall.html#DriverCall` (+ `#DriverCallWaitingForSchedule`, `#DriverCallAwaitingAcceptance`, `#DriverCallRejectDialog`, `#DriverCallDeclined`, `#DriverCallAcceptedOffDay`, `#DriverCallAcceptedOnDay`, `#DriverCallPaused`, `#DriverCallSubmitted`, `#DriverCallVerify`), `Design Artifact/mobile/DriverCall.html#DriverCallMobile` (+ `#DriverCallMobileAccepted`, `#DriverCallMobilePermission`, `#DriverCallMobileTrip`, `#DriverCallMobileArrived`, `#DriverCallMobileOffline`), and the Driver Call additions to `Design Artifact/spk/SPKDetail.html#SPKDetailDriverCall`, `Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule`, `Design Artifact/settings/SettingsTargets.html#SettingsTargets` (+ `#SettingsTargetsNew`, `#SettingsTargetsEdit`), linked from `Design Artifact/index.html` (Step screens 22, Mobile app 28).

- **Web DriverCall.** One step screen for every role that reaches it; only `allowedActions` change. Header: SPK number, vehicle plate, `Driver Call`, plain-text sub-state pill and the route circle icon; a muted line names the Driver executor, the verifier, the module and "no stooring fee". Cards: the Workshop destination (name, code, address, geopoint, `Geofence radius 100 m`, vendor link internal/external) and the planned day read-only from `spk_schedule.planned_date` (`Wed, 4 Nov 2026 (WIB)`, source `spk_schedule.planned_date`). States: `Waiting for schedule` (no Accept, Reject or Start; explanatory note), `Awaiting acceptance` (`Accept` primary, `Reject…`), the reject dialog (`Reason (required)`, `Preferred new day (optional)`, `Note (optional)`, `Cancel`, `Send rejection`), `Declined — waiting for the Planner` (recorded reason, preferred day and note read-only; no driver action), `Accepted` off the day (`Start work` disabled at 45% opacity with `Start work opens on the planned day`; today shown in WIB) and on the day (`Start work` enabled), `In Progress` (`Route to workshop` map card with the geofence ring, destination, address and geofence status; `Work clock` with started, working time, paused; `Pause…` and the primary `Submit step` with the note that Submit is always available while In Progress, also without GPS), `Paused` (clock and trail stopped, `Resume` primary, `Submit step` disabled at 45% with `Resume to submit`), `Submitted` (`Auto_Geofence`, `arrived_at` server time, distance; the document rows driver, workshop, arrival time, method with no trail/coordinates and no stooring line) and `Driver Call verify` (facts plus the `Location trail` map, Start → Pause → Resume → Submit, arrival point and distance, `Return with note` and `Verify`, and the notice "Visible to Planner and System Admin only — this view is access-logged.").
- **Mobile DriverCallMobile.** The phone shows the Driver Call notification (`Driver Call — take B 1234 XYZ to Workshop Internal Bekasi`, planned day in WIB, address, `Accept` and `Reject`), `Waiting for schedule`, the reject bottom sheet (required reason, optional preferred day and note; `Send rejection`, `Cancel`), `Declined — waiting for the Planner`, `Accepted` off-day (Start work disabled at 45% with `Start work opens on the planned day`) and on-day (Start work enabled), the location-permission explainer (Expo location asked once, recorded only between Start work and Submit, stops on Pause and at Submit, only Planner and System Admin see the recorded trail, manual Submit always available; `Allow location` / `Not now`), `In Progress` (map and route to the workshop with the 100 m geofence ring, clock, `Pause`, `Submit step`), the Pause reason sheet (`Resume to submit`), the arrival state (`Arrived at the workshop — Submitted automatically at 08:31:07 WIB`, `Auto_Geofence`), the manual fallback (`No GPS fix — submit manually`; `Manual`, server arrival time, position absent without GPS) and `Offline — no submit until connected` (draft kept, no point sent, no arrival recorded). The phone uses the existing bottom navigation; no new tab.
- **SPKDetail, MaintenanceSchedule and SettingsTargets.** `SPKDetail` gains the `SPKDetailDriverCall` variant: the step card shows the Driver Call title, Workshop target, planned day, `Driver Call · Submitted` state line with arrival time, method and distance, `Open verify`; the `Arrival evidence` card (driver, workshop, arrival server time, method, geofence result, worked/paused, trail map) is for Planner and System Admin only and says so, is access-logged and never appears on the SPK document, invoice or Driver phone. `MaintenanceSchedule` keeps every Plan A/B/C/D card and adds Driver Call cards (`Driver Call`, workshop, vehicle · Driver, state line `Awaiting acceptance` / `Accepted` / `Declined — waiting for the Planner`, notice line `Driver notified 08:05` / `Accepted 09:42 WIB` / `Planner notified 10:15`) and the note legend with the six state pills, the acceptance reset on move/Missed and the unchanged Field Coordinator alerts. `SettingsTargets` gains the `Geofence` column (Warehouse and Pool `—`; Workshop `100 m`, `150 m`, `100 m`), and the New/Edit target forms show the Workshop-only `Geofence radius (m)` field (default `100`, example `150`, hint `50–1000 m. Used for Driver Call arrival; default 100`, refused at the field when outside 50–1000) beside the required Address and Geopoint; the New form example is a Workshop and the Warehouses and Pools keep no radius.
- **States and accessibility.** Cards and tables wrap text instead of overflowing at 1440×900 (the schedule's narrow day cards use wrapping plain-text lines; only the SPK number stays nowrap); status pills always carry text; buttons keep a text label and outline icon; disabled buttons are at 45% opacity with their reason beside them; the phone keeps 48px targets; the kit's focus, reduced-motion and colour rules are unchanged. No new token was added to `_kit` or to this file.
- **Evidence.** `docs/superpowers/plans/evidence/2026-12-19-e-*.png` — 22 PNGs at 1440×900 rendered through `specs/tools/serve-artifact.mjs` with the primary `@playwright/test` 1.64.1: the ten web `DriverCall` states (In Progress, Waiting for schedule, Awaiting acceptance, Reject dialog, Declined, Accepted off-day, Accepted on-day, Paused, Submitted, Verify), the six mobile states (`DriverCallMobile`, Accepted, Permission, Trip, Arrived, Offline), `SPKDetail#SPKDetailDriverCall`, `MaintenanceSchedule`, `SettingsTargets`, `SettingsTargetsNew`, `SettingsTargetsEdit` and the index. 22 pages OK, 0 console, page or request errors, no horizontal overflow.

### Stock Opname via SPK (Plan F, DEC-191)

The Stock Opname via SPK screens use the existing tokens only (no new colour, type, spacing, radius or shadow): the same main sheet, header with title and status pills, white cards, tables with right-aligned numeric columns, note blocks, buttons and floating rail. Visual targets: `Design Artifact/steps/StockOpnameSPK.html#StockOpnameSPK` (+ `#StockOpnameSPKConfig`, `#StockOpnameSPKStopped`, `#StockOpnameSPKRevealed`, `#StockOpnameSPKSubmitted`, `#StockOpnameSPKVerify`), `Design Artifact/spk/SPKDetail.html#SPKDetailStockOpnameBlind` and `#SPKDetailStockOpname`, `Design Artifact/steps/StepVerify.html#StepVerifyStockOpname`, `Design Artifact/approvals/CompletionReview.html#CompletionReviewStockOpname` and `#CompletionReviewStockOpnameCounter`, and the coexistence label on `Design Artifact/inventory/StockOpname.html#StockOpname`; notes only on `ApprovalsWarehouse.html#ApprovalsWarehouse` and `StockOpnameApproval.html#StockOpnameApproval`.

- **Blind count (`StockOpnameSPK`).** StepBanner header with the Warehouse target label (`SPK-2612200201 · WH-JKT-01 · Gudang Jakarta · Step 2 of 3`), `Stock Opname`, the `In Progress` pill and the inventory circle icon; a muted line names the title, executor Warehouse Manager Andi (assigned WH-JKT-01), verifier and module. The white `Parts to count` card carries the note "System quantity and variance are hidden until you submit the count." and a table of only `Part` (SKU · name), `Unit`, `Physical quantity` input and the `Counted` / `Not counted` pill — **no System or Variance column, no average cost or stock balance and no value derived from them anywhere in the DOM**. Bottom actions `Save count`, `Stop counting`, `Submit count`; the right column shows `Instructions for the counter` and the `Blind count` facts.
- **Stop early (`StockOpnameSPKStopped`).** A warn note `Counting stopped — 2 of 3 parts counted · uncounted parts are not adjusted.`, the uncounted row disabled with the `Not counted` pill, the confirmation copy of `Stop counting`, `Keep counting` and `Submit count`. The screen stays blind.
- **Revealed count (`StockOpnameSPKRevealed`).** After Submit count the summary reads `Partially counted — 2 of 3 parts counted` and the table adds `System`, `Physical` (with a lock icon), `Variance`, `Reason code` select and `Note` input. Counted non-zero variance: required reason code (Damaged, Entry_Error, Lost, Found) and note, here missing with the red error "Choose a reason code and add a note for this variance." under the row; zero variance: `No reason needed`; uncounted: `—` in System and Variance, `Not counted` in Physical and `Not counted — not adjusted · no quantity, reason or note`. `Save reasons` and `Submit step`.
- **Submitted (`StockOpnameSPKSubmitted`).** Read-only result table (system, physical, variance, reason pill, note; uncounted `Not counted — not adjusted`), the ok note `Partially counted — 2 of 3 parts counted` with "Waiting for the Planner to verify. No stock has been adjusted yet — the variance posts only when the Approver approves SPK completion.", a `Status` card (`Pending SPK completion`) and a `What happens next` card; no executor action.
- **Verify (`StockOpnameSPKVerify`, `StepVerifyStockOpname`).** The same result table with `Pending SPK completion`, the statement "Verifying does not change stock. The variance posts only at SPK completion approval.", and the Decision card with `Return with note` and `Verify` — no Approve, adjust or post control. The shell uses the StepVerify banner/back link.
- **Planner configuration (`StockOpnameSPKConfig`).** General settings (Title, executor role Warehouse Manager, Verified by Planner, instructions textarea, Optional No, Next step opens On submit) and `Parts to count` (required pill, searchable parts field, removable chips in order, `Add another part`) with the validation and eligibility notes; no warehouse selector and no approval setting.
- **SPKDetail (`SPKDetailStockOpname`, `SPKDetailStockOpnameBlind`).** Warehouse-target SPK header with no vehicle/plate/odometer; three-step strip (Stock Verified, Stock Opname, Mechanic Action Locked). The Stock Opname card before the reveal shows only `Counting in progress · 2 of 3 parts entered` and `Open step`; after the reveal it shows `Partially counted — 2 of 3 parts counted · 1 variance line · waiting for the Planner to verify` and `Open verify`. No system quantity or variance before the reveal and no Approve stock opname action on the card.
- **Completion review (`CompletionReviewStockOpname`, `CompletionReviewStockOpnameCounter`).** The `Stock Opname — SA-2612200101` card shows the counted/uncounted note, the full-width table (`Part`, `Unit`, `System`, `Physical`, `Variance`, `Reason code`, `Note`, uncounted row `Not counted — not adjusted`), the bold confirmation "Approving this completion posts the counted variances to WH-JKT-01 · Gudang Jakarta." and the posting sentence, then the Decision card with `Reject` and `Approve completion` for a Supervisor who is not the counter. The Counter variant shows the same card but the Decision card carries the `Not available to the counter` pill and the red note "You counted this stock opname; another Approver must approve the completion." with no Approve button; the Setup-mode marked exception is stated.
- **Standalone coexistence and queue notes.** `StockOpname.html#StockOpname` keeps its rows, system quantity column, `Save draft` and `Submit for approval`, and adds the note "Standalone stock opname — approved in Approvals › Warehouse; posts when the Approver approves it. An SPK Stock Opname step is counted blind in the SPK and posts at SPK completion." and a link to the SPK artboard. `ApprovalsWarehouse` and `StockOpnameApproval` keep the standalone sheets/tyre count rows and add "Stock Opname steps of an SPK are approved with the SPK completion — not here."
- **States and accessibility.** Cards and tables wrap text instead of overflowing at 1440×900; status and variance always carry text, never colour alone; every input has a visible label or aria-label and row errors are tied with aria-describedby/role=alert; buttons keep text labels and outline icons; the kit's focus, reduced-motion and contrast rules are unchanged. No new token was added to `_kit` or to this file.
- **Evidence.** `docs/superpowers/plans/evidence/2026-12-19-f-*.png` — 15 PNGs at 1440×900 rendered through `specs/tools/serve-artifact.mjs` (port 4196) with the primary `@playwright/test` 1.64.1: `stock-opname-spk-{blind,config,stopped,revealed,submitted,verify}`, `spk-detail-stock-opname{-blind,}`, `step-verify-stock-opname`, `completion-review-stock-opname{-counter,}`, `stock-opname-standalone`, `approvals-warehouse`, `stock-opname-approval` and `index`; all 15 pages OK with 0 console/page/request errors and no horizontal overflow; the blind screens were checked to carry no System/Variance header or revealed cell. Render script: `.superpowers/sdd/2026-12-19-stock-opname-step/render-f.mjs`.

### SPK and Report Breakdown group discussion (Plan G, DEC-192)

The group-discussion screens use the existing tokens only (no new colour, type, spacing, radius or shadow): the same main sheet, header with title and pills, white or frost cards, note blocks, outline-icon buttons, circle avatars and floating rail. Visual targets: `Design Artifact/spk/SPKDiscussion.html#SPKDiscussion` (Report phase), `#SPKDiscussionSPKPhase` (SPK phase and messages), `#SPKDiscussionComposer` (composer and Approver may send), `#SPKDiscussionClosed` (SPK completed archive), `#SPKDiscussionRejectedArchive` (rejected report archive), `#SPKDiscussionNoAccess`; and `Design Artifact/mobile/MobileSPKDiscussion.html#MobileSPKDiscussion` (phone Report phase + attachment sheet), `#MobileSPKDiscussionSPKPhase` (SPK phase messages + voice recording), `#MobileSPKDiscussionVideo` (short video + composer) and `#MobileSPKDiscussionArchive` (closed archive + no access). SPK-phase entries are labelled `SPK discussion` and report-phase entries `Report discussion` (the compact `SPKList` row link shows `Discuss` with accessible name and title `SPK discussion`). Entry links sit on `SPKDetail`, `SPKList`, `MechanicMobileStep` (the assigned Mechanic's phone entry, shown only when `discussion.read` is in the thread's `allowedActions`), `BreakdownReports`, `CreateSPKFromReport`, `MobileReports` and the screen index.

- **Thread frame.** Web header: crumb `Report Breakdown / RB-… · Group discussion` or `Surat Perintah Kerja / SPK-… · Group discussion`, `Report discussion` or `SPK discussion`, `Open`/`Closed` pill and a phase pill `Report phase` or `SPK phase`; phone header uses the report/SPK number as the small line and `Report discussion` / `SPK discussion` as the title. A muted context line names the report or SPK target, title, reporter or creator and — for a converted report — `same thread`. Right column cards: thread facts (`Report only` / `Linked`, same thread id), access in this phase, media rules and lifecycle.
- **Messages.** Each message is an avatar circle with initials and a bubble (frost for others, pale blue for the signed-in author, right-aligned), a meta line with the author's current name and effective role (resolved at read time from `author_id`), a small role/qualification pill and WIB time, the body as plain text, and at most one attachment block in white with a thin border and 16 px radius: Photo thumbnail + `image/jpeg` + bytes + `View photo`; Video poster with play circle and duration + filename/MIME/duration/bytes; Voice play circle + waveform bars + duration + MIME/codec/bytes. Playable media is streamed only through the API media route after a per-request participant + thread Open + attachment Active/stored file Ready check; never a pre-signed object-store URL or redirect. No edit or delete control exists on any bubble. Empty threads show `No messages yet`.
- **Composer.** A white bordered box under the newest message with a plain textarea, a foot row of pill chips `Photo`, `Short video · ≤60 s`, `Voice note · ≤5 min`, a right-aligned `n/4000` counter and the red `Send` pill; below it one muted line stating one attachment per message, text-only/attachment-only/text + one attachment, empty refused, no edit/delete and recorded attachments not live calls. A selected file appears as a frost row with poster/icon, name, MIME, duration, bytes, `Done · private signed upload · not yet sent` and a ghost `Remove`; a warn note lists the one-attachment, empty-send, 4,001-character, closed-thread and server content refusals. On the phone the composer becomes a bordered box at the bottom and the attachment button opens a bottom sheet with large 48 px rows `Take photo`, `Record short video`, `Record voice note`, `Cancel`; recording screens show a timer, waveform or video preview, `Retake`/`Stop and use`/`Use video` and the limit lines.
- **Permissions and phases.** `allowedActions` drives the composer and Send: a participant on an Open thread sees them; a reader without `discussion.post`, a non-participant and every Closed archive do not. The Report phase screen shows the reporter (`breakdown_reports.entered_by`, the user who submitted/entered the report; never the subject driver's user id), Planner, System Admin and Field Coordinator (FC may send) read/post; an Approver has no access before an SPK exists. The SPK phase screen shows the Planner/System Admin (`spk.create`), Supervisor/GM/SA (`spk.approve`, Approver may send), assigned Mechanic/Warehouse Manager, executed users (kept), shared-header assignee/claimant, and the FC who is no longer qualified after conversion with the note that her earlier message remains. The no-access state is a centred frost/white empty card with a lock circle icon, the sentence `You do not have access to this discussion`, the participant rule in short and no message, author, metadata or thread id; the phone uses a red-tinted banner and a white empty card with the same rule.
- **Archives.** A Closed thread shows a warn lock note `SPK completed — archive` or a bad lock note `Report rejected — archive` with the closure date and the read-only audience sentence; every message keeps its text and author/time, each attachment becomes a muted poster/metadata block with a grey `Media deleted · Purged <WIB>` or `Purge pending · retrying worker` chip instead of a play button. The composer disappears. Right column: `Archive access` with `discussion.read` and `discussion.post — absent` pills, audience rows; `What stays / what goes` with `kept forever`/`deleted by worker`; the media-unavailable sentence with HTTP 410 `DISCUSSION_MEDIA_UNAVAILABLE`; media is served only through the API stream route, never a pre-signed URL or redirect. Phone archive uses a yellow lock banner, metadata chips and a note stating no composer, Send, edit, delete, play, download or link. No reopen or restore control exists.
- **States and accessibility.** At 1440×900 the web main sheet is about 1240 px wide; message bubbles never force horizontal scrolling, long names/keys wrap, empty/refusal text is plain and readable, status is always a text pill (never colour alone), every media play button has an accessible name with author and duration, buttons keep text labels and outline icons, and the kit focus, reduced-motion and contrast rules are unchanged. Phone targets are at least 48 px tall with 44–48 px controls and text sizes 11–15 px inside the 320 px phone frame. No new token was added to `_kit` or to this file.
- **Evidence.** `docs/superpowers/plans/evidence/2026-12-20-g-*.png` — 17 PNGs at 1440×900 rendered through `specs/tools/serve-artifact.mjs` (port 4202) with the primary `@playwright/test` 1.64.1: `spk-discussion-{report,spk-phase,composer,closed-archive,rejected-archive,no-access}`, `mobile-spk-discussion-{report,spk-phase,video-composer,archive}`, `spk-detail-entry`, `spk-list-entry`, `breakdown-reports-entry`, `create-spk-from-report-entry`, `mobile-reports-entry`, `mechanic-mobile-step-entry`, `index`. Zero console, page or request errors and no horizontal overflow at 1440×900; the earlier Plan A–F artboards and states are preserved.

### Approval Stamp
A dashed box that says whose stamp will be placed ("Approved by Supervisor: Budi S."). On Approve, the box turns solid red on Pale Mist and the stamp is pressed in with the time (about 450ms, a slight scale and rotation settling flat); Reject dims. With reduced motion it simply fades in.

### Chassis Map
One drawing component for every unit type, generated only from the layout and drawn top-down like the real unit with its body removed: front at the top, the ladder frame (two rails and cross-members), a front bumper bar on a powered unit or a kingpin on a towed one, a fifth-wheel plate over the drive group of a tractor head, axles with hub caps, and the tyres in their true places: a steer axle well ahead of the drive group, tandem axles close together, single or dual tyres per side. Tyres are status-tinted rounded rectangles seen from above, with tread marks and the position code inside; Act now is dashed red, Empty is a dashed outline, the chosen tyre has a 3.5px red ring. Spare tyres lie flat between the rails as circles. No cab, box or trailer body is drawn. Alerts are numbered badges on the tyre and in the alert list beside it. Read only everywhere except the Part Replacement step.

## Do's and Don'ts

### Do:
- **Do** keep one filled BMI red button per region; make every other action secondary or outlined.
- **Do** use petrol for links, info states, navigation icons and the first chart series.
- **Do** write every status as text inside its pill; color only reinforces it.
- **Do** place the logo in a white circle at the top of the rail (and of the phone header), blended into its surface, and in grayscale on printed SPK documents and invoices.
- **Do** give every module one screen for every role that reaches it; a role changes only which actions show (allowedActions), never the layout.
- **Do** use tabular numerals and single-line dates, SPK numbers, SKUs and plates in tables.
- **Do** give every phone target at least 48px and every Pass/Fail control at least 44px tall.
- **Do** put an outline icon beside the label in navigation, step cards, Settings items and Add or Back buttons, from the one icon set (24px grid, 2px stroke).
- **Do** keep motion to feedback (100 to 200ms), dialogs (about 300ms) and the stamp (about 450ms), with a reduced-motion fade.

### Don't:
- **Don't** fill a destructive button with red, or use brand red for an error or status.
- **Don't** use Logo Gold as text or a thin line on white.
- **Don't** use petrol for a primary action or an error, or red for information.
- **Don't** add resting shadows to cards inside the main sheet, nest cards, or add thick side stripes to cards, list items or alerts.
- **Don't** use emoji or text glyphs as icons, or show an icon without its label outside the collapsed rail.
- **Don't** put two facts in one table cell or let a date wrap across lines.
- **Don't** use a grey lighter than Faint Slate (#6B7280) for text on white.
- **Don't** stretch, recolor or crop the logo, or place it directly on brand red.
