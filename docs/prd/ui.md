# 7. UI specification

> Part of the BMI Stooring System spec (§7 UI specification except the action map). Core rules, roles, state machines, business rules and decisions: [PRD.md](../../PRD.md). Section numbers and IDs are unchanged from the single-file PRD v2.4.


This section fixes where objects sit, how pages are divided and how users move between screens. It does not fix visual style (0.1), except the BMI brand in 7.8.

## 7.1 Layout authority

The design artifact in `Design Artifact/` (index: `Design Artifact/index.html`) is the visual target of the end product (DEC-96). The built web and mobile screens SHALL look like their artboards.

| Binding: build exactly as the artboard shows | Not binding |
| --- | --- |
| Which regions a screen has and where each object sits; which pages, tabs, steps, panels and dialogs exist, and their order | Sample data, names, numbers and dates shown in an artboard (they are placeholders) |
| The full visual design: the shell (floating rail, logo circle, main sheet, pill tabs), colours, type sizes and weights, spacing, corner radii, shapes, elevation, icons, status pills, the chassis map, motion | The `?review` strip (role switch, allowedActions, state labels): a design-review aid, never product UI |
| How the user moves from screen to screen (section 6, 7.6) and which controls each role sees (allowedActions, DEC-93) | How the artboard is coded: its HTML, CSS and kit script are a reference to reproduce, not code to import |
| Status names and meanings; every status shows its text label, never colour alone | Wording of hints and empty states, within the artboard's tone |
| App name BMI Stooring System, the BMI logo and the brand tokens (7.8) | |

Data that the spec keeps in master data (modules, steps, classes, layouts, tyre positions, statuses) is drawn from data, never written into screens, even where an artboard shows fixed examples. DESIGN.md records the same design as tokens and rules; where it and an artboard differ, the artboard wins and DESIGN.md is corrected.

## 7.2 Global layout patterns

| Pattern | Rule |
| --- | --- |
| App shell | A floating navigation rail on the left and one main screen (DEC-94). Items: Dashboard, Surat Perintah Kerja, Report Breakdown, Schedule, Approvals, Inventory, Vehicles, Documents, Reports, Settings, shown by the user's effective capabilities through the menu table of 2.4 (`NAV-9`, `REQ-IAM-013`); the outcome with the default matrix of 2.2 is: the System Admin sees every item; Mechanics have no Approvals item and Planners see it only while Planner approval is on. Accounting sees Dashboard, Invoices, Customers, Vehicles (read only) and Reports; Supervisors and the System Admin also see Invoices and Customers, the GM sees them read only. The Access Manager has its own navigation: Users and roles, Audit log. In Setup mode the System Admin sees only Setup and go live, Inventory, Vehicles, Documents and Settings (REQ-IAM-010). The rail is a floating capsule: the BMI logo in a circle at the top (it opens the dashboard), one circular icon per item, then the expand button and the user's circle at the foot. Collapsed is the default: each item shows its name as a tooltip and a waiting count on the icon's corner; the active item is a filled circle. Expand widens the same capsule to show names and counts; the choice is saved per user, the toggle works by keyboard, and the main screen moves aside without losing width (screen AppShellCollapsed). The main screen is one raised white sheet that holds everything of the page: the title, status pills and primary action in its header row, then the tabs as a pill group inside the sheet, then the content. The bell ([`NotificationCenter`](<../../Design Artifact/shell/NotificationCenter.html#NotificationCenter>)) sits with the page actions in that header row (DEC-82, DEC-94). |
| List page | Header with the primary create button, then tabs, a filter row, the table. Rows waiting for the current user are marked and carry Open. |
| Master-detail page | List on the left, detail of the selected row on the right; selecting a row never leaves the page. |
| Step screen | Context banner (SPK number, plate, "Step n of N", module, hint), the form, a bottom action bar aligned right (Save draft, Submit step). Raise change request sits in the content, not in the bar. |
| Form page | Cards in data-entry order and a bottom bar (Cancel, Save draft or Save, main action). Forms are full pages. Small actions use a side panel or a dialog: Replace and Rotate a tyre, column chooser, export, Cancel SPK, Worn out, Scrap, deactivate, void, Correct baseline. |
| [Settings](<../../Design Artifact/settings/Settings.html#Settings>) | Same shell; the Settings home groups items in cards (Surat Perintah Kerja; Fleet and maintenance; Alerts and system); each opens its own page. Users and roles is not in Settings. |
| One field per column | Each data item has its own sortable, filterable column; never two items in one column or two lines in one cell; wide tables offer a column chooser; a matrix cell holds one value. A person column shows the name; the role gets its own column where it matters. |
| Responsive | Web screens are desktop first and usable on a tablet. The mobile app (R1 step 7; the Supervisor menu in release 2, DEC-98) is mobile first at 390 × 844, one app whose menu follows the role. |

## 7.3 Screen inventory

Every artboard of the design artifact ([Design Artifact/index.html](<../../Design Artifact/index.html>)), grouped by area, with the requirements it serves. Every screen, dialog, side panel and state has its own page, named after the screen (DEC-107); there is no page that holds several screens. Dialog artboards show the dialog over its parent page.

| Screen | Title in the canvas | P | Requirements |
| --- | --- | --- | --- |
| **Shell and general** |  |  |  |
| [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) | Sign in (web) | P0 | REQ-IAM-001 |
| [`NotificationCenter`](<../../Design Artifact/shell/NotificationCenter.html#NotificationCenter>) | Notification center | P0 | REQ-NTF-001 |
| [`AppShellCollapsed`](<../../Design Artifact/shell/AppShellCollapsed.html#AppShellCollapsed>) | App shell: navigation collapsed | P0 | 7.2 App shell, DEC-82 |
| [`Main`](<../../Design Artifact/index.html#Main>) | Screen map | - | Overview of the canvas only; not built |
| **Dashboards** |  |  |  |
| [`Dashboard`](<../../Design Artifact/dashboard/Dashboard.html#Dashboard>) | Dashboard (Supervisor) | P0 | REQ-DSH-001 |
| [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>) | Dashboard (Planner) | P0 | REQ-DSH-002 |
| [`DashboardMechanic`](<../../Design Artifact/dashboard/DashboardMechanic.html#DashboardMechanic>) | Dashboard (Mechanic) | P0 | REQ-DSH-003 |
| [`DashboardWarehouse`](<../../Design Artifact/dashboard/DashboardWarehouse.html#DashboardWarehouse>) | Dashboard (Warehouse Manager) | P0 | REQ-DSH-004 |
| [`DashboardAdmin`](<../../Design Artifact/dashboard/DashboardAdmin.html#DashboardAdmin>) | Dashboard (System Admin) | P0 | REQ-DSH-005 |
| [`DashboardDispatcher`](<../../Design Artifact/dashboard/DashboardDispatcher.html#DashboardDispatcher>) | Dashboard (Field Coordinator) | P0 | REQ-DSH-006 |
| **Surat Perintah Kerja** |  |  |  |
| [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>) | Surat Perintah Kerja tab | P0 | REQ-SPK-010 |
| [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) | Create SPK: Flow composer | P0 | REQ-SPK-001, REQ-SPK-004, REQ-SPK-017, REQ-SPK-018, REQ-SPK-019, REQ-SPK-020, REQ-SPK-022, REQ-SPK-023 |
| [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>) | Workflow composer: List view | P0 | REQ-SPK-019, REQ-SPK-020, REQ-SPK-021, REQ-SPK-022, REQ-SPK-023, DEC-184 |
| [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) | Gateway and condition editor | P0 | REQ-SPK-019, REQ-SPK-022, REQ-SPK-023, REQ-ENG-019, REQ-ENG-020, REQ-ENG-021, REQ-ENG-025, DEC-184 |
| [`CreateSPKFromAlert`](<../../Design Artifact/spk/CreateSPKFromAlert.html#CreateSPKFromAlert>) | Create SPK from an alert | P0 | REQ-SPK-012 |
| [`SPKRejected`](<../../Design Artifact/spk/SPKRejected.html#SPKRejected>) | Surat Perintah Kerja rejected | P0 | REQ-SPK-007 |
| [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) | Surat Perintah Kerja detail | P0 | REQ-SPK-011 |
| [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) | SPK detail: verification and completion | P0 | REQ-ENG-005, REQ-ENG-006 |
| [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) | Verify a step | P0 | REQ-ENG-005, REQ-ENG-007 |
| [`StepLocked`](<../../Design Artifact/spk/StepLocked.html#StepLocked>) | Step state: locked | P0 | REQ-ENG-008 |
| [`StepReturned`](<../../Design Artifact/spk/StepReturned.html#StepReturned>) | Step state: returned | P0 | REQ-ENG-008 |
| [`CancelSPK`](<../../Design Artifact/spk/CancelSPK.html#CancelSPK>) | Cancel Surat Perintah Kerja (dialog) | P0 | REQ-SPK-008 |
| [`ChangeRequest`](<../../Design Artifact/spk/ChangeRequest.html#ChangeRequest>) | Raise a change request | P0 | REQ-CR-001 |
| [`CreateSPKRevision`](<../../Design Artifact/spk/CreateSPKRevision.html#CreateSPKRevision>) | Revise an SPK (amendment) | P0 | REQ-CR-003 |
| [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) | SPK document (step assignment with work, spare parts without money, results, notes, attachments and times — two waiting times per step — plus two caps per step; one cost table with the stooring area and a `Total only` row; creation and completion caps side by side at the bottom; `Template v2`; one A4 page; a longer document continues with Page x of y and no data is cut; footer checksum) | P0 | REQ-SPKD-001 to REQ-SPKD-005, REQ-SPKD-007, REQ-SPKD-008, DEC-171, DEC-172, DEC-173, DEC-174 |
| **Steps** |  |  |  |
| [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>) | Step: Stock | P0 | REQ-STK-001 to REQ-STK-006 |
| [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) | Step: Part Purchase (bought outside) | P0 | REQ-PUR-001 to 008 |
| [`StockReversal`](<../../Design Artifact/steps/StockReversal.html#StockReversal>) | Stock step: reversal after submit | P0 | REQ-STK-008 |
| [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>) | Step: Mechanic Action | P0 | REQ-MEC-001, REQ-MEC-002 |
| [`MechanicExternal`](<../../Design Artifact/steps/MechanicExternal.html#MechanicExternal>) | Mechanic Action: external team | P0 | REQ-MEC-003 |
| [`PartCheck`](<../../Design Artifact/steps/PartCheck.html#PartCheck>) | Step: Part Check | P0 | REQ-CHK-002 |
| [`Mobilisasi`](<../../Design Artifact/steps/Mobilisasi.html#Mobilisasi>) | Step: Mobilisasi (web view and verification of the route, trail and stooring) | P0 | REQ-MBL-002 to REQ-MBL-006, DEC-99 |
| [`PartCheckVerify`](<../../Design Artifact/steps/PartCheckVerify.html#PartCheckVerify>) | Verify a Part Check step | P0 | REQ-CHK-003 |
| [`CreateSPKFromCheck`](<../../Design Artifact/spk/CreateSPKFromCheck.html#CreateSPKFromCheck>) | Draft SPK from a Part Check | P0 | REQ-CHK-003, REQ-CHK-004 |
| [`MechanicMobileCheck`](<../../Design Artifact/mobile/MechanicMobileCheck.html#MechanicMobileCheck>) | Mobile: Part Check step | P0 (R1 step 7, DEC-98) | REQ-CHK-002 |
| [`SPKDocumentCheck`](<../../Design Artifact/spk/SPKDocumentCheck.html#SPKDocumentCheck>) | SPK document of a Part Check SPK | P0 | REQ-CHK-006, REQ-CHK-007, REQ-SPKD-008 |
| [`Placement`](<../../Design Artifact/steps/Placement.html#Placement>) | Step: Part Replacement map | P0 | REQ-PLC-001 to REQ-PLC-010 |
| [`PlacementReplace`](<../../Design Artifact/steps/PlacementReplace.html#PlacementReplace>) | Part Replacement: replace | P0 | REQ-PLC-003, REQ-PLC-004 |
| [`PlacementRotate`](<../../Design Artifact/steps/PlacementRotate.html#PlacementRotate>) | Part Replacement: rotate | P0 | REQ-PLC-005 |
| [`DocStep`](<../../Design Artifact/steps/DocStep.html#DocStep>) | Step: Document renewal | P0 | REQ-DOC-007 |
| **Approvals** |  |  |  |
| [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>) | Approvals (inbox) | P0 | REQ-APR-001, REQ-APR-002 |
| [`ApprovalsWarehouse`](<../../Design Artifact/approvals/ApprovalsWarehouse.html#ApprovalsWarehouse>) | Approvals: Warehouse tab | P0 | REQ-APR-003 |
| [`ApprovalsHistory`](<../../Design Artifact/approvals/ApprovalsHistory.html#ApprovalsHistory>) | Approvals: History | P0 | REQ-APR-007 |
| [`ApprovalReview`](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>) | Review approval: creation | P0 | REQ-SPK-005, REQ-APR-004 |
| [`AmendmentReview`](<../../Design Artifact/approvals/AmendmentReview.html#AmendmentReview>) | Review approval: amendment | P0 | REQ-CR-004, REQ-CR-005 |
| [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) | Review: completion approval | P0 | SM-SPK T13, T14 |
| [`StockOpnameApproval`](<../../Design Artifact/approvals/StockOpnameApproval.html#StockOpnameApproval>) | Review: Stock opname | P0 | REQ-INV-011 |
| [`TyreCountApproval`](<../../Design Artifact/approvals/TyreCountApproval.html#TyreCountApproval>) | Review: Tyre count | P0 | REQ-TYR-012 |
| **Schedule** |  |  |  |
| [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>) | Maintenance schedule (Planner) | P0 | REQ-SCH-001 to REQ-SCH-003, REQ-SCH-006 |
| [`ScheduleDispatcher`](<../../Design Artifact/schedule/ScheduleDispatcher.html#ScheduleDispatcher>) | Maintenance schedule (Field Coordinator, read only) | P0 | REQ-SCH-005 |
| [`ScheduleMonth`](<../../Design Artifact/schedule/ScheduleMonth.html#ScheduleMonth>) | Maintenance schedule, month view | P0 | REQ-SCH-001, REQ-SCH-002 |
| **Vehicles** |  |  |  |
| [`Vehicles`](<../../Design Artifact/fleet/Vehicles.html#Vehicles>) | Vehicles tab (Chassis and parts) | P0 | REQ-VEH-001, REQ-PLC-010 |
| [`VehicleOverview`](<../../Design Artifact/fleet/VehicleOverview.html#VehicleOverview>) | Vehicles: Overview tab | P0 | REQ-VEH-001, REQ-VEH-006 |
| [`VehicleDocuments`](<../../Design Artifact/fleet/VehicleDocuments.html#VehicleDocuments>) | Vehicles: Documents tab | P0 | REQ-DOC-011 |
| [`VehicleSPKHistory`](<../../Design Artifact/fleet/VehicleSPKHistory.html#VehicleSPKHistory>) | Vehicles: SPK history tab | P0 | REQ-VEH-008 |
| [`VehicleInspections`](<../../Design Artifact/fleet/VehicleInspections.html#VehicleInspections>) | Vehicles: Inspections tab | P0 | REQ-PM-004 |
| [`AddVehicle`](<../../Design Artifact/fleet/AddVehicle.html#AddVehicle>) | Add vehicle with first documents | P0 | REQ-VEH-002 |
| [`VehicleEdit`](<../../Design Artifact/fleet/VehicleEdit.html#VehicleEdit>) | Edit vehicle | P0 | REQ-VEH-003 |
| [`VehicleDeactivate`](<../../Design Artifact/fleet/VehicleDeactivate.html#VehicleDeactivate>) | Deactivate vehicle (dialog) | P0 | REQ-VEH-004 |
| [`VehicleOdometer`](<../../Design Artifact/fleet/VehicleOdometer.html#VehicleOdometer>) | Vehicles: odometer history and manual reading | P0 | REQ-VEH-005, REQ-VEH-006 |
| [`OdometerVoid`](<../../Design Artifact/fleet/OdometerVoid.html#OdometerVoid>) | Void odometer reading (dialog) | P0 | REQ-VEH-007 |
| [`PartsBaseline`](<../../Design Artifact/fleet/PartsBaseline.html#PartsBaseline>) | Parts baseline (first entry) | P0 | REQ-BSL-001 to REQ-BSL-003 |
| [`BaselineCorrect`](<../../Design Artifact/fleet/BaselineCorrect.html#BaselineCorrect>) | Correct parts baseline (dialog) | P0 | REQ-BSL-005 |
| [`AdminInspectionForm`](<../../Design Artifact/fleet/AdminInspectionForm.html#AdminInspectionForm>) | Record inspection for a driver | P0 | REQ-PM-004 |
| [AdminBreakdownForm](<../../Design Artifact/fleet/AdminBreakdownForm.html#AdminBreakdownForm>) | Report Breakdown for a driver | P0 | REQ-BRK-001 |
| **Documents** |  |  |  |
| [`Documents`](<../../Design Artifact/documents/Documents.html#Documents>) | Documents tab | P0 | REQ-DOC-011 |
| [`AddDocument`](<../../Design Artifact/documents/AddDocument.html#AddDocument>) | Add document (first entry) | P0 | REQ-DOC-008 |
| [`DocumentScan`](<../../Design Artifact/documents/DocumentScan.html#DocumentScan>) | View scan | P0 | REQ-DOC-011 |
| [`DocumentCorrectEntry`](<../../Design Artifact/documents/DocumentCorrectEntry.html#DocumentCorrectEntry>) | Correct a first document entry | P0 | REQ-DOC-009 |
| **Inventory: parts** |  |  |  |
| [`Inventory`](<../../Design Artifact/inventory/Inventory.html#Inventory>) | [Inventory](<../../Design Artifact/inventory/Inventory.html#Inventory>) | P0 | REQ-INV-001, REQ-TYR-004 |
| [`AddPart`](<../../Design Artifact/inventory/AddPart.html#AddPart>) | Inventory: Add part | P0 | REQ-INV-002 |
| [`PartDetail`](<../../Design Artifact/inventory/PartDetail.html#PartDetail>) | Inventory: Part detail | P0 | REQ-INV-001 |
| [`PartEdit`](<../../Design Artifact/inventory/PartEdit.html#PartEdit>) | Inventory: Edit part | P0 | REQ-INV-002 |
| [`PartDeactivate`](<../../Design Artifact/inventory/PartDeactivate.html#PartDeactivate>) | Deactivate part (dialog) | P0 | REQ-INV-003 |
| [`GoodsReceipts`](<../../Design Artifact/inventory/GoodsReceipts.html#GoodsReceipts>) | Inventory: Goods Receipts | P0 | REQ-INV-004 |
| [`GoodsReceiptForm`](<../../Design Artifact/inventory/GoodsReceiptForm.html#GoodsReceiptForm>) | New Goods Receipt | P0 | REQ-INV-004 |
| [`GoodsReceiptDetail`](<../../Design Artifact/inventory/GoodsReceiptDetail.html#GoodsReceiptDetail>) | Goods Receipt detail | P0 | REQ-INV-004 |
| [`GRCorrection`](<../../Design Artifact/inventory/GRCorrection.html#GRCorrection>) | GR correction | P0 | REQ-INV-005 |
| [`StockCard`](<../../Design Artifact/inventory/StockCard.html#StockCard>) | Inventory: Stock card | P0 | REQ-INV-007 |
| [`StockCardExport`](<../../Design Artifact/inventory/StockCardExport.html#StockCardExport>) | Stock card: Export | P0 | REQ-INV-008 |
| [`StockOpname`](<../../Design Artifact/inventory/StockOpname.html#StockOpname>) | Inventory: Stock opname | P0 | REQ-INV-010 |
| [`StockOpnameReturned`](<../../Design Artifact/inventory/StockOpnameReturned.html#StockOpnameReturned>) | Stock opname returned (also serves a returned tyre count) | P0 | REQ-INV-011, REQ-TYR-012 |
| **Inventory: tyres** |  |  |  |
| [`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) | Inventory: Tyres | P0 | REQ-TYR-005 |
| [`TyreColumns`](<../../Design Artifact/inventory/TyreColumns.html#TyreColumns>) | Tyres: column chooser | P0 | REQ-TYR-005 |
| [`ReceiveTyres`](<../../Design Artifact/inventory/ReceiveTyres.html#ReceiveTyres>) | Receive tyres: new tyres | P0 | REQ-TYR-006 |
| [`RetreadReceipt`](<../../Design Artifact/inventory/RetreadReceipt.html#RetreadReceipt>) | Receive tyres: retread return | P0 | REQ-TYR-009 |
| [`RetreadDispatch`](<../../Design Artifact/inventory/RetreadDispatch.html#RetreadDispatch>) | Send tyres to retread | P0 | REQ-TYR-008 |
| [`RetreadList`](<../../Design Artifact/inventory/RetreadList.html#RetreadList>) | Inventory: Tyres, Retread | P0 | REQ-TYR-008 |
| [`RetreadDispatchDetail`](<../../Design Artifact/inventory/RetreadDispatchDetail.html#RetreadDispatchDetail>) | Retread dispatch detail | P0 | REQ-TYR-008 |
| [`TyreWornOut`](<../../Design Artifact/inventory/TyreWornOut.html#TyreWornOut>) | Tyres: confirm Worn out | P0 | REQ-TYR-010 |
| [`TyreScrap`](<../../Design Artifact/inventory/TyreScrap.html#TyreScrap>) | Tyres: confirm Scrap | P0 | REQ-TYR-010 |
| [`TyreCount`](<../../Design Artifact/inventory/TyreCount.html#TyreCount>) | Inventory: Tyres, Tyre count | P0 | REQ-TYR-011 |
| **Settings** |  |  |  |
| [`Settings`](<../../Design Artifact/settings/Settings.html#Settings>) | Settings (home) | P0 | 7.2 |
| [`SettingsSPKPresets`](<../../Design Artifact/settings/SettingsSPKPresets.html#SettingsSPKPresets>) | Settings: SPK presets | P0 | REQ-REG-003, REQ-REG-005 |
| [`SettingsModules`](<../../Design Artifact/settings/SettingsModules.html#SettingsModules>) | Settings: Modules | P0 | REQ-REG-008 |
| [`DeactivateModule`](<../../Design Artifact/settings/DeactivateModule.html#DeactivateModule>) | Deactivate a module (dialog) | P0 | REQ-REG-005, REQ-REG-008 |
| [`RenamePreset`](<../../Design Artifact/settings/RenamePreset.html#RenamePreset>) | Rename an SPK preset (dialog) | P0 | REQ-REG-003, DEC-162 |
| [`PMPackageForm`](<../../Design Artifact/settings/PMPackageForm.html#PMPackageForm>) | New or edit a PM package (dialog) | P0 | REQ-REG-007, DEC-164 |
| [`ActivateModule`](<../../Design Artifact/settings/ActivateModule.html#ActivateModule>) | Activate a module (dialog) | P0 | REQ-REG-005, REQ-REG-008 |
| [`SettingsAlertRules`](<../../Design Artifact/settings/SettingsAlertRules.html#SettingsAlertRules>) | Settings: Alert rules | P0 | REQ-PM-007 to REQ-PM-010 |
| [`ChassisLayouts`](<../../Design Artifact/settings/ChassisLayouts.html#ChassisLayouts>) | Vehicle classes and chassis layouts | P0 | REQ-PLC-013 |
| [`DocumentTypes`](<../../Design Artifact/settings/DocumentTypes.html#DocumentTypes>) | Settings: Document types | P0 | REQ-DOC-002 |
| [`SettingsServiceCatalog`](<../../Design Artifact/settings/SettingsServiceCatalog.html#SettingsServiceCatalog>) | Settings: Service catalog | P0 | REQ-MEC-005 |
| [`SettingsPartItemTypes`](<../../Design Artifact/settings/SettingsPartItemTypes.html#SettingsPartItemTypes>) | Settings: Part item types | P0 | REQ-BSL-007 |
| [`SettingsPMPackages`](<../../Design Artifact/settings/SettingsPMPackages.html#SettingsPMPackages>) | Settings: PM packages per vehicle class (intervals, tasks, preset; deactivate and activate) | P0 | REQ-REG-007 |
| [`SettingsAlertThresholds`](<../../Design Artifact/settings/SettingsAlertThresholds.html#SettingsAlertThresholds>) | Settings: Alert thresholds | P0 | REQ-PM-006 |
| [`SettingsTyreStatuses`](<../../Design Artifact/settings/SettingsTyreStatuses.html#SettingsTyreStatuses>) | Settings: Tyre statuses | P0 | REQ-TYR-003 |
| `SettingsIntegrations` | Settings: Integrations (WhatsApp, Protrack/Cartrack, external tools) | P1 | DQ-05 (no artboard yet; follows 7.2) |
| **Access Manager area** |  |  |  |
| [`UsersRoles`](<../../Design Artifact/access/UsersRoles.html#UsersRoles>) | Users and roles: Accounts (Name, NIP, Email, Role, Status, Last sign-in; the NIP is the unique cap identity) | P0 | REQ-IAM-002 to REQ-IAM-004, DEC-172 |
| [`AMAccountForm`](<../../Design Artifact/access/AMAccountForm.html#AMAccountForm>) | New or edit account: name, NIP, email, role; the NIP is unique, alphanumeric 1-20 (no hyphen), required on create and editable by the Access Manager with an audit record (DEC-171, DEC-172) | P0 | REQ-IAM-002, DEC-171, DEC-172 |
| [`AMRolesPermissions`](<../../Design Artifact/access/AMRolesPermissions.html#AMRolesPermissions>) | Users and roles: Roles and permissions | P0 | REQ-IAM-005 |
| [`AMAccessHistory`](<../../Design Artifact/access/AMAccessHistory.html#AMAccessHistory>) | Users and roles: Access history | P0 | REQ-IAM-003 |
| [`AuditLog`](<../../Design Artifact/access/AuditLog.html#AuditLog>) | Audit log | P0 | REQ-IAM-007 |
| **Reports** |  |  |  |
| [`Reports`](<../../Design Artifact/reports/Reports.html#Reports>) | Reports (Cost) | P1 | REQ-RPT-001, REQ-RPT-002 |
| [`ReportsTyres`](<../../Design Artifact/reports/ReportsTyres.html#ReportsTyres>) | Reports: Tyres | P1 | REQ-RPT-003 |
| [`ReportsMaintenance`](<../../Design Artifact/reports/ReportsMaintenance.html#ReportsMaintenance>) | Reports: Maintenance | P1 | REQ-RPT-003 |
| [`ReportsInventory`](<../../Design Artifact/reports/ReportsInventory.html#ReportsInventory>) | Reports: Inventory | P1 | REQ-RPT-003 |
| [`ReportsStepTime`](<../../Design Artifact/reports/ReportsStepTime.html#ReportsStepTime>) | Reports: Step time | P1 | REQ-RPT-005, REQ-DSH-010 |
| **Mobile app (390 × 844)** |  |  |  |
| [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) | Sign in; the menu follows the role | P0 | REQ-MOB-001 |
| [`DashboardDriver`](<../../Design Artifact/mobile/DashboardDriver.html#DashboardDriver>) | Driver home | P0 | REQ-DSH-007 |
| [MobileInspection](<../../Design Artifact/mobile/MobileInspection.html#MobileInspection>) | Driver and Mechanic: inspection | P0 | REQ-MOB-003, REQ-BRK-008, REQ-BRK-009 |
| [MobileReportBreakdown](<../../Design Artifact/mobile/MobileReportBreakdown.html#MobileReportBreakdown>) | Driver, Mechanic, Field Coordinator, System Admin: Report Breakdown | P0 | REQ-BRK-001 |
| [`DriverOdometer`](<../../Design Artifact/mobile/DriverOdometer.html#DriverOdometer>) | Driver: record odometer | P0 | REQ-MOB-003 |
| [`DriverHistory`](<../../Design Artifact/mobile/DriverHistory.html#DriverHistory>) | Driver: history | P0 | REQ-MOB-003 |
| [`MechanicMobileHome`](<../../Design Artifact/mobile/MechanicMobileHome.html#MechanicMobileHome>) | Mechanic: my steps | P0 (DEC-98) | REQ-MOB-002, REQ-MOB-010 |
| [`MechanicMobileStep`](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>) | Mechanic: Mechanic Action step | P0 (Mechanic and System Admin field menu, DEC-98) | REQ-MOB-002 |
| [`MechanicMobilePlacement`](<../../Design Artifact/mobile/MechanicMobilePlacement.html#MechanicMobilePlacement>) | Mechanic: Part Replacement step | P0 (DEC-98) | REQ-MOB-002 |
| [`MechanicMobileHistory`](<../../Design Artifact/mobile/MechanicMobileHistory.html#MechanicMobileHistory>) | Mechanic: history | P0 (DEC-98) | REQ-MOB-002, DQ-04 |
| [`MobilisasiMobile`](<../../Design Artifact/mobile/MobilisasiMobile.html#MobilisasiMobile>) | Mechanic and System Admin: Mobilisasi step (route, location trail, Finish stooring) | P0 (DEC-98, DEC-99) | REQ-MBL-002 to REQ-MBL-005 |
| [`SupervisorMobileHome`](<../../Design Artifact/mobile/SupervisorMobileHome.html#SupervisorMobileHome>) | Supervisor/GM: approvals | P1 | REQ-MOB-005 |
| [`SupervisorMobileReview`](<../../Design Artifact/mobile/SupervisorMobileReview.html#SupervisorMobileReview>) | Supervisor/GM: review and decide | P1 | REQ-MOB-005 |
| [`SupervisorMobileFleet`](<../../Design Artifact/mobile/SupervisorMobileFleet.html#SupervisorMobileFleet>) | Supervisor/GM: fleet today | P1 | REQ-MOB-005 |
| [`SupervisorMobileHistory`](<../../Design Artifact/mobile/SupervisorMobileHome.html#SupervisorMobileHistory>) | Supervisor/GM: decision history | P1 | REQ-MOB-005, DQ-04 |
| [`MobileProfile`](<../../Design Artifact/mobile/MobileProfile.html#MobileProfile>) | Mobile: profile and settings (every role) | P0 (DEC-100; the push mute settings of REQ-NTF-003 stay P1) | REQ-MOB-001, DQ-01, DQ-03 |
| [`DispatcherMobileFleet`](<../../Design Artifact/mobile/DispatcherMobileFleet.html#DispatcherMobileFleet>) | Field Coordinator: fleet availability | P0 | REQ-MOB-006 |
| [`DispatcherMobileSchedule`](<../../Design Artifact/mobile/DispatcherMobileSchedule.html#DispatcherMobileSchedule>) | Field Coordinator: schedule, read only | P0 | REQ-MOB-006 |
| [`DispatcherMobileAlerts`](<../../Design Artifact/mobile/DispatcherMobileAlerts.html#DispatcherMobileAlerts>) | Field Coordinator: alerts | P0 | REQ-MOB-006, REQ-NTF-002 |
| [FileUploadStates](<../../Design Artifact/components/FileUploadStates.html#FileUploadStates>) | Component: file upload states (FileDrop) | P0 | REQ-FUP-001 to 007 |
| [MechanicMobileUpload](<../../Design Artifact/mobile/MechanicMobileUpload.html#MechanicMobileUpload>) | Mechanic: photos uploading in the background, submit when done | P0 (DEC-98) | REQ-FUP-006, REQ-FUP-011 to 015 |
| [PhotoViewer](<../../Design Artifact/components/PhotoViewer.html#PhotoViewer>) | Component: photo and file viewer (dialog) | P0 | REQ-FUP-016, REQ-ENG-010, REQ-APR-009, REQ-APR-010 |
| **Field Coordinator requests and purchases (R1)** | - | - | - |
| [BreakdownReports](<../../Design Artifact/spk/BreakdownReports.html#BreakdownReports>) | Report Breakdown list | P0 | REQ-BRK-005 |
| [ReportBreakdownForm](<../../Design Artifact/spk/ReportBreakdownForm.html#ReportBreakdownForm>) | Report Breakdown form on the web (Mechanic, Field Coordinator, System Admin) | P0 | REQ-BRK-001 |
| [CreateSPKFromReport](<../../Design Artifact/spk/CreateSPKFromReport.html#CreateSPKFromReport>) | Create SPK from a Report Breakdown | P0 | REQ-BRK-003, REQ-BRK-006 |
| [UrgentReportPopup](<../../Design Artifact/shell/UrgentReportPopup.html#UrgentReportPopup>) | Urgent report pop-up (blocking) | P0 | REQ-BRK-004 |
| [MobileReports](<../../Design Artifact/mobile/MobileReports.html#MobileReports>) | Field Coordinator and System Admin: reports, read only | P0 | REQ-MOB-006, REQ-BRK-005 |
| [FCMobilePurchase](<../../Design Artifact/mobile/FCMobilePurchase.html#FCMobilePurchase>) | Field Coordinator: Part Purchase step | P0 | REQ-PUR-001 to 008, REQ-MOB-006 |
| [SAMobileHome](<../../Design Artifact/mobile/SAMobileHome.html#SAMobileHome>) | System Admin: field menu | P0 | REQ-MOB-008 |
| [RejectReport](<../../Design Artifact/spk/RejectReport.html#RejectReport>) | Reject a report (dialog) | P0 | REQ-BRK-007, DQ-11 |
| **Invoices and customers** | - | - | - |
| [DashboardAccounting](<../../Design Artifact/dashboard/DashboardAccounting.html#DashboardAccounting>) | Dashboard (Accounting) | P0 | REQ-DSH-009 |
| [InvoiceList](<../../Design Artifact/billing/InvoiceList.html#InvoiceList>) | Invoices | P0 | REQ-BIL-008, REQ-BIL-009 |
| [InvoiceDetail](<../../Design Artifact/billing/InvoiceDetail.html#InvoiceDetail>) | Invoice detail | P0 | REQ-BIL-003 to 006 |
| [InvoicePayment](<../../Design Artifact/billing/InvoicePayment.html#InvoicePayment>) | Record payment (dialog) | P0 | REQ-BIL-006 |
| [InvoiceVoid](<../../Design Artifact/billing/InvoiceVoid.html#InvoiceVoid>) | Void invoice (dialog) | P0 | REQ-BIL-006 |
| [InvoiceDocument](<../../Design Artifact/billing/InvoiceDocument.html#InvoiceDocument>) | Invoice print (black and white) | P0 | REQ-BIL-007 |
| [Customers](<../../Design Artifact/billing/Customers.html#Customers>) | [Customers](<../../Design Artifact/billing/Customers.html#Customers>) | P0 | REQ-BIL-001 |
| [CustomerForm](<../../Design Artifact/billing/CustomerForm.html#CustomerForm>) | Add or edit customer | P0 | REQ-BIL-001 |
| [SettingsBilling](<../../Design Artifact/settings/SettingsBilling.html#SettingsBilling>) | Settings: Invoices and tax | P0 | REQ-BIL-004, REQ-BIL-007 |
| [SettingsStooringRates](<../../Design Artifact/settings/SettingsStooringRates.html#SettingsStooringRates>) | Settings: Stooring rates | P0 | REQ-MEC-010 |
| [OpeningBalance](<../../Design Artifact/inventory/OpeningBalance.html#OpeningBalance>) | Inventory: opening balance before go-live | P0 | REQ-INV-013 |
| [ChangePassword](<../../Design Artifact/shell/ChangePassword.html#ChangePassword>) | Change password at first sign-in | P0 | REQ-IAM-009 |
| [SetupGoLive](<../../Design Artifact/setup/SetupGoLive.html#SetupGoLive>) | System Admin: Setup mode and Go live | P0 | REQ-IAM-010 |
| [SettingsVendors](<../../Design Artifact/settings/SettingsVendors.html#SettingsVendors>) | Settings: Vendors | P0 | REQ-INV-014 |
| [PlacementTrailer](<../../Design Artifact/steps/PlacementTrailer.html#PlacementTrailer>) | Part Replacement on a trailer tail (towed unit, spare) | P0 | REQ-PLC-017 to 020 |
| [SetupImport](<../../Design Artifact/setup/SetupImport.html#SetupImport>) | System Admin: bulk import of master data (Setup mode) | P0 | REQ-IAM-011, REQ-DOC-013, REQ-BSL-008 |
| **Dialogs, panels and states named by the action map (DEC-107)** | - | - | - |
| [`ForgotPassword`](<../../Design Artifact/shell/ForgotPassword.html#ForgotPassword>) | Forgot password | P0 | DQ-02, DEC-102 |
| [`ResetPassword`](<../../Design Artifact/shell/ResetPassword.html#ResetPassword>) | Reset password (from the link) | P0 | DQ-02, DEC-102 |
| [`UserMenu`](<../../Design Artifact/shell/UserMenu.html#UserMenu>) | User menu (panel) | P0 | C-04 |
| [`LeaveConfirm`](<../../Design Artifact/components/LeaveConfirm.html#LeaveConfirm>) | Leave without saving? (dialog) | P0 | C-12, C-13 |
| [`DiscardConfirm`](<../../Design Artifact/components/DiscardConfirm.html#DiscardConfirm>) | Discard your changes? (dialog) | P0 | C-16 |
| [`DeactivateMaster`](<../../Design Artifact/components/DeactivateMaster.html#DeactivateMaster>) | Deactivate a master record (dialog) | P0 | C-32 |
| [`ExportDialog`](<../../Design Artifact/components/ExportDialog.html#ExportDialog>) | Export (dialog) | P0 | C-26, REQ-RPT-001 |
| [`StartFromPreset`](<../../Design Artifact/spk/StartFromPreset.html#StartFromPreset>) | Start from preset (dialog) | P0 | REQ-REG-003 |
| [`SavePreset`](<../../Design Artifact/spk/SavePreset.html#SavePreset>) | Save as preset (panel) | P0 | REQ-REG-003 |
| [`PartPicker`](<../../Design Artifact/spk/PartPicker.html#PartPicker>) | Add part (panel) | P0 | REQ-SPK-017 |
| [StockLotPicker](<../../Design Artifact/steps/StockLotPicker.html#StockLotPicker>) | Choose stock lots for a line (panel) | P0 | REQ-PTR-002 |
| [PartItemHistory](<../../Design Artifact/fleet/PartItemHistory.html#PartItemHistory>) | History of a part item (panel) | P0 | REQ-PTR-003, REQ-PTR-005 |
| [ReportsParts](<../../Design Artifact/reports/ReportsParts.html#ReportsParts>) | Reports: Parts | P1 | REQ-PTR-006 |
| [`AssignStep`](<../../Design Artifact/spk/AssignStep.html#AssignStep>) | Assign or reassign a step (dialog) | P0 | FLW-PLN-09 |
| [`CorrectStepTime`](<../../Design Artifact/spk/CorrectStepTime.html#CorrectStepTime>) | Correct step time (dialog) | P0 | REQ-ENG-014 |
| [`PauseStep`](<../../Design Artifact/steps/PauseStep.html#PauseStep>) | Why are you pausing? (dialog) | P0 | C-21, REQ-ENG-013 |
| [`StartEarlier`](<../../Design Artifact/steps/StartEarlier.html#StartEarlier>) | I started earlier (panel) | P0 | C-20, REQ-ENG-014 |
| [`ReleaseStep`](<../../Design Artifact/steps/ReleaseStep.html#ReleaseStep>) | Release step (dialog) | P0 | FLW-PLN-09 |
| [`SwitchTeam`](<../../Design Artifact/steps/SwitchTeam.html#SwitchTeam>) | Switch team? (dialog) | P0 | REQ-MEC-003 |
| [`CatalogPicker`](<../../Design Artifact/steps/CatalogPicker.html#CatalogPicker>) | Add service (panel) | P0 | REQ-MEC-001 |
| [`NothingBought`](<../../Design Artifact/steps/NothingBought.html#NothingBought>) | Nothing bought? (dialog) | P0 | REQ-PUR-007 |
| [`StepPaused`](<../../Design Artifact/steps/StepPaused.html#StepPaused>) | Step paused, with Resume | P0 | C-22, REQ-ENG-013 |
| [`VehicleChassis`](<../../Design Artifact/fleet/VehicleChassis.html#VehicleChassis>) | Vehicle: Chassis and parts | P0 | REQ-PLC-002, REQ-BSL-005 |
| [`ChangeDriver`](<../../Design Artifact/fleet/ChangeDriver.html#ChangeDriver>) | Change driver (dialog) | P0 | REQ-VEH-010 |
| [`GoLiveConfirm`](<../../Design Artifact/setup/GoLiveConfirm.html#GoLiveConfirm>) | Go live? (dialog) | P0 | REQ-IAM-010 |
| [`BackToSetupConfirm`](<../../Design Artifact/setup/BackToSetupConfirm.html#BackToSetupConfirm>) | Back to Setup mode? (dialog) | P0 | REQ-IAM-010, DEC-132 |
| [`MobilePauseSheet`](<../../Design Artifact/mobile/MobilePauseSheet.html#MobilePauseSheet>) | Mobile: why are you pausing? (sheet) | P0 | C-21, REQ-MOB-009 |

The AI sidebar and its settings page have no artboard yet and are deferred to a later release (see 11.3); they follow the patterns of 7.2. `SettingsIntegrations` (DQ-05) also has no artboard yet. The design canvas screens are currently in English only; the Indonesian translation of the UI is deferred to a later release (see 11.3), with Indonesian as the default language once delivered.

## 7.4 Key screen layouts

Regions are listed left to right, top to bottom. Screens not listed follow their canvas artboard and the patterns of 7.2.

| Screen | Layout | Primary actions |
| --- | --- | --- |
| [`Dashboard`](<../../Design Artifact/dashboard/Dashboard.html#Dashboard>) and role dashboards | Summary cards across the top; below, "Needs my action" (wider, left) and a status or work list (right) | Open the item |
| [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>) | Header with "+ Create SPK"; tabs with counts; filter row (search, type, vehicle); table (SPK, vehicle, type, status, current step, waiting on, action) | Open, Create |
| [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) | Header: title, Start from preset, Save as preset. Left: Surat Perintah Kerja card (title, vehicle with chips, category, priority, Vehicle goes to the workshop, description) and Checks card. Right: the workflow composer with the Flow / List toggle in its toolbar and, in Flow, the Steps palette and `Add gateway` at the top right (module cards). The canvas holds assignment step cards and gateway diamonds joined by directional edges. Step cards are simple at rest: number/label, module icon, Title, executor and assignee summary, badges `START`, `VERIFY FIRST`, `OPTIONAL`, `SHARED` and a `JOIN` or `SPLIT` mode badge when applicable. A palette card dragged into the canvas morphs into the full step card with general settings defaults filled; dropped on empty canvas it is a new start step, dropped on an arrow it is inserted between the two nodes, and dropped outside or cancelled with Esc it changes nothing. Hover, keyboard focus or tap opens the detail overlay with the general settings — Title, Executor role(s), Assignee, Verified by, Optional, Instructions, Next step opens, and the Join/Split mode selectors only when the node has more than one incoming or outgoing edge (default `AND`) — and the module-specific section; the overlay never moves a node or edge and flips to stay inside the canvas at its edges. Toolbar: Undo, Redo, Auto-layout, Add gateway. Bottom: Cancel, Save draft, Submit for approval | Submit for approval |
| [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>) | Header with the Flow / List toggle. List view of the same plan: rows grouped by readiness level under group headers, `START STEPS` first; `Filter: All / My steps / Verify first / module` and `Group by: readiness level` above the table. Each step row: step number/label, module icon, Title, module/executor/assignee, `JOIN`/`SPLIT` mode badges when applicable, then the columns `Opens when (all)` (predecessor chips, each with its verified-first or on-submit gate and a `＋` editor), `Feeds into` (successor chips; `End/Completion` for a sink) and `Next step opens` (`VERIFY FIRST`, `ON SUBMIT` or `FINAL STEP` badge and `Verified by <role>`). A start row shows `— none · start step`; a gateway row shows kind, status and active branches; a shared row is one row with `SHARED`, connected SPKs and per-SPK slice progress. Hover, focus or tap opens the same detail overlay; a row dragged within one group reorders the display only | Edit a dependency (`＋`), drag a row within its group, open the detail overlay |
| [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) | Dialog over the composer. Junction kind `AND` / `XOR` / `OR` with direction `split` or `join`; for `XOR`/`OR` splits the decider role (default `Planner or System Admin`; the Planner may configure it, role rules may restrict), an optional default branch (only pre-selected for the decider, never automatic) and one branch row per outgoing edge with a structured condition builder (field, operator, value; `all`/`any`/`not`; a branch with no condition is always true) and a condition preview; an `AND` split shows all branches always active with no condition fields, no decider and no default branch; on a step node with more than one incoming or outgoing edge the same `AND` (default)/`XOR`/`OR` Join and Split selectors appear. Validation errors are shown at the field/branch and in the dialog summary at Save; no script editor or free-form code input. `Save gateway`, `Cancel` | Save gateway |
| [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) | Header (number, type, status; SPK document (the one A4-page document of DEC-171, every `spk.view` holder), Raise change request, Cancel SPK). A row of step cards with status and Open on the user's step (Reverse issue on a submitted Stock step). Below: left description, cost so far, timeline; right the approval block. The step cards show the module, the executor, the status and one line of the current phase; the step the user can open carries the artboard's red outline (DEC-169) | Open step |
| [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) | Header with SPK document (one A4 page; every `spk.view` holder); step cards with Verify and Return on submitted steps; Completion card with "Request completion approval" (disabled with the reason until every active step is Verified or Skipped, every active gateway is `Done` and every step-node `XOR`/`OR` split is decided, then "Completion requested by …" while the request waits) and, for an Approver, Approve completion and Reject while a request waits; approval block right. The step cards show the module and who submitted or verified it; no tracker or Context card (DEC-169) | Verify, Request completion, Approve completion |
| [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) | Banner "Verify step n of N"; the work read only, with every photo and invoice as a thumbnail that opens PhotoViewer; executor stamp; verification card (note, required to return; stamp preview; Return to executor, Verify) | Verify |
| [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>) | Banner; part table (part, planned, source, in stock, quantity used, unit price) with a tyre picker (code, serial number) under each tyre line; cards for invoice images and change request; bottom bar | Submit step |
| [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>) | Banner with the work to do; team switch Internal or External; services table (catalog service, fixed price, mechanic); repair photos; labor total left of the bottom bar | Submit step |
| [`Placement`](<../../Design Artifact/steps/Placement.html#Placement>) | Banner; left the chassis map (editable); right the selected tyre with Replace and Rotate, tyres available to fit (Issued to this SPK), legend; bottom bar. Replace and Rotate open in the right panel | Replace, Rotate, Submit step |
| [`DocStep`](<../../Design Artifact/steps/DocStep.html#DocStep>) | Banner; left the current document read only; right the renewed document form (number, issue date, new expiry, scan, cost, receipt) with validation | Submit step |
| [`ApprovalReview`](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>), [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) | Header (SPK, approval type, status; CompletionReview shows Open SPK document — the one A4-page document of DEC-171, Not final until Completed). Left: description, vehicle, parts, steps (executed by, verified by) and an Evidence card (completion: each step's photos, invoices and placement snapshot; creation: the photos of the source report). Right: decision card (reason, stamp preview, Reject, Approve completion), rules card, history card | Approve completion, Reject |
| [`AmendmentReview`](<../../Design Artifact/approvals/AmendmentReview.html#AmendmentReview>) | Left: reason, comparison table (field, current, proposed) with changed lines marked, step states. Right: decision card (Reject, Approve revision) and outcomes | Approve revision |
| [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>), [`ApprovalsWarehouse`](<../../Design Artifact/approvals/ApprovalsWarehouse.html#ApprovalsWarehouse>), [`ApprovalsHistory`](<../../Design Artifact/approvals/ApprovalsHistory.html#ApprovalsHistory>) | Tabs Surat Perintah Kerja, Warehouse, History with counts; type chips and search; master-detail (table left, preview right with "Open review") | Open review |
| [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>) | Week or month calendar with SPK cards per day; left lists "Not on the schedule" and "Missed the planned day"; cards are dragged directly | Drag a card |
| [`Vehicles`](<../../Design Artifact/fleet/Vehicles.html#Vehicles>) | Search and "+ Add vehicle"; left the vehicle list; right the profile with tabs and header buttons "+ Parts baseline", "Create SPK"; Chassis and parts tab: map left (read only), alert list right with "Create SPK" per alert and "Correct baseline" per untouched part item | Create SPK |
| [`PartsBaseline`](<../../Design Artifact/fleet/PartsBaseline.html#PartsBaseline>) | Two cards: Tyres (position table) and Service parts (with next due and status); bottom Skip for now, Save baseline | Save baseline |
| [`Documents`](<../../Design Artifact/documents/Documents.html#Documents>) | Three summary cards; left a matrix of vehicles by document type (vehicle status column, one status per cell); right the selected document with renewal history | Open SPK, + Add document, View scan |
| [`Inventory`](<../../Design Artifact/inventory/Inventory.html#Inventory>) | Parts or Tyres picker beside the title. Parts mode: "+ Add part", "+ Goods Receipt"; tabs Stock, Goods Receipts, Stock card, Stock opname; summary cards; stock table left, stock card of the selected part right. Tyres mode: "Receive tyres", "Send to retread"; tabs Tyres, Retread, Tyre count. Buttons of one mode never show in the other | + Goods Receipt, Receive tyres |
| [`GoodsReceiptForm`](<../../Design Artifact/inventory/GoodsReceiptForm.html#GoodsReceiptForm>) | Left: header card (generated number, date, supplier, PO, invoice) and item table with "+ Add item" (parts only). Right: summary and "what posting does". Bottom: Cancel, Save draft, Post receipt | Post receipt |
| [`StockOpname`](<../../Design Artifact/inventory/StockOpname.html#StockOpname>), [`TyreCount`](<../../Design Artifact/inventory/TyreCount.html#TyreCount>) | Banner; row with count date, counted by, rack filter, summary; the sheet; a row with a variance or Missing and no reason shows an error under the table; bottom Save draft, Submit for approval | Submit for approval |
| [`ReceiveTyres`](<../../Design Artifact/inventory/ReceiveTyres.html#ReceiveTyres>), [`RetreadReceipt`](<../../Design Artifact/inventory/RetreadReceipt.html#RetreadReceipt>) | Receipt type switch on top (New tyres, Retread return). Header card and tyre table; right summary and "what confirming does"; bottom Cancel, Save draft, Confirm receipt | Confirm receipt |
| [`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) | Eight status cards; open-dispatch strip with Receive; filter row with column chooser; master-detail (tyre table left, detail with history and actions right) | Send to retread, Worn out, Scrap |
| [`SettingsSPKPresets`](<../../Design Artifact/settings/SettingsSPKPresets.html#SettingsSPKPresets>) | Header: Back to Settings, New preset (DEC-162). Left: table of presets, each once at its newest version (name, category, steps, version, used by, status) with search and a category filter. Right: the selected preset (version, category, workshop flag, the document types, PM packages and alert rules that use it, its steps with module icon, executor and details); bottom Deactivate, Rename, Edit steps in Create SPK | Edit steps in Create SPK |
| [`SettingsPMPackages`](<../../Design Artifact/settings/SettingsPMPackages.html#SettingsPMPackages>) | Header: Back to Settings, New package. Search and a class filter; table (package with its code and status, class, interval, preset); right the selected package (code, name, class, interval in km and days, SPK preset, its tasks in order); bottom Deactivate or Activate, Edit package. New package and Edit package open [`PMPackageForm`](<../../Design Artifact/settings/PMPackageForm.html#PMPackageForm>) | Edit package |
| [`SettingsAlertRules`](<../../Design Artifact/settings/SettingsAlertRules.html#SettingsAlertRules>) | Left: the alert rules (PM due, Document expiry, Tyre tread, Part item life), each showing Drafts SPK with its preset or Alert only. Right: Trigger card for the selected rule (PM: due soon km and days, and a preset per package; Document: warning days and a preset per document type; Tyre: Act now and due soon tread, pressure tolerance; Part item: due soon % of life and check time) and When it triggers card (Show the alert only or Show the alert and draft an SPK, Draft the SPK at, Preset, Priority, category of the SPK, Notify roles, Checks) | Save (refused while a check fails), Discard |
| [`ChassisLayouts`](<../../Design Artifact/settings/ChassisLayouts.html#ChassisLayouts>) | Left classes; centre layout header and axle table; right preview drawn by the map component; bottom Discard, Save as new layout version | Save layout |
| [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) | Toolbar (Print, Download PDF) and one A4 paper page: a compact header and summary (title, category, priority, source, report reference, creator with name, NIP and time, vehicle plate and class, description); the step assignment, each step with its work content, spare parts used (name and quantity, no money), results, notes, attachments as text and its own times — including two separate waiting times (waiting to start and waiting for verification) and, for a no-work-time step, `Started —` with its first action — and two BMI system-cap columns on the right (executed and verified: action and context, an empty wet-signature area, name, role, NIP and time); the placement block only inside a Part Replacement step with a snapshot; one cost table with only the rows and columns that have money and the stooring area beside its fee, plus a `Total only` row for a category with a total but no step line; no execution-time table, one total line (working, paused, waiting, lead time) under the steps; one APPROVAL block at the bottom with the creation and completion caps side by side; black and white, no photos, document checksum (8 uppercase hex) and `Template v2` in the footer, Not final until Completed; a normal 5-step SPK is one page, and longer content continues with Page x of y and no data is cut (DEC-171, DEC-172, DEC-173, DEC-174) | Download PDF |
| [`Reports`](<../../Design Artifact/reports/Reports.html#Reports>) | Export; tabs Cost, Tyres, Maintenance, Inventory; filter row (period, class); summary cards, charts and tables per tab (REQ-RPT-002, REQ-RPT-003) | Export |
| [`ReportsStepTime`](<../../Design Artifact/reports/ReportsStepTime.html#ReportsStepTime>) | Reports tabs with Step time selected; filter row (period, category, vehicle class, internal or external); five summary cards (lead time, waiting to start, working, waiting for verification with the largest share marked, entered starts); Where the time goes per module (stacked bar per module: waiting to start, working, paused, waiting for verification); Pause reasons; Longest phases table (SPK, vehicle, step, executor, phase, time); By person table (GM and Supervisor only) | Export; row opens the SPK |
| [`PartCheck`](<../../Design Artifact/steps/PartCheck.html#PartCheck>) | Context bar; step time bar (Start, Pause); SPK description. Left: one card per part (number, part, what to check, Complete or what is missing; Condition; Good, Repair, Replace; Unsafe to drive when not Good; photos with Add) and Add a finding not on the list. Right: Summary (Good, Repair, Replace, not decided, what happens at verification), Checks, Overall note | Save draft, Submit step (refused until every part is complete) |
| [`CreateSPKFromCheck`](<../../Design Artifact/spk/CreateSPKFromCheck.html#CreateSPKFromCheck>) | Header with Draft and priority, link to the check SPK; note that Activate means submit for approval. Left: findings carried over with decision, Unsafe mark, condition and photos. Right: steps built from the findings with executors and Edit steps in Create SPK. Bottom: reason field | Discard draft (reason required), Activate: submit for approval |
| Mobile screens | Header, one task per screen, large touch targets, bottom navigation with the role's four or five menu items | per role |
| [InvoiceList](<../../Design Artifact/billing/InvoiceList.html#InvoiceList>) | Header with the date filter; tabs Draft, Issued, Paid, Void, Not billable, All with counts; filter row (customer, vehicle, search); table (invoice, date, customer, vehicle, SPKs, total, status, due date) | Open |
| [InvoiceDetail](<../../Design Artifact/billing/InvoiceDetail.html#InvoiceDetail>) | Header (number or Draft, status, Print, Void). Left: customer card, vehicle card, lines table (item, kind, SPK reference, quantity, unit price, amount) and adjustment lines. Right: totals card (subtotal, tax, total), payment card, history. Bottom: Issue invoice on a Draft, Record payment on an Issued invoice | Issue, Record payment |
| [ReportBreakdownForm](<../../Design Artifact/spk/ReportBreakdownForm.html#ReportBreakdownForm>) | One card: vehicle, finding note (required), photos, urgency as four pills; the location is captured when sent | Send |
| [CreateSPKFromReport](<../../Design Artifact/spk/CreateSPKFromReport.html#CreateSPKFromReport>) | As CreateSPK, with a Report reference card (number, kind, urgency, reporter, note, photos, location, read only) above the step list and "Report reference: RB-yymmddNNNN" in the description | Submit for approval |
| [UrgentReportPopup](<../../Design Artifact/shell/UrgentReportPopup.html#UrgentReportPopup>) | A dialog over any page with no close control: vehicle, reporter, note, first photo, location, time, and the count when several wait; focus stays inside (`role="alertdialog"`) | Create SPK |
| [PartPurchase](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) | Banner; header card (vendor, receipt number and date, receipt photos); line table from the SPK part list (part, kind, shortfall hint and unit read only; quantity bought and unit price typed; line total), no add or remove; a large calculated total, updated as you type | Submit step |

## 7.4a Workflow composer: Flow and List views, detail overlay and gateway editor (DEC-184)

Applies to the composer of Create SPK and the screens that reuse it (CreateSPK, CreateSPKFromAlert, CreateSPKFromReport, CreateSPKRevision) and to the three artboards [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) (Flow), [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>) (List) and [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) (gateway and condition editor). Requirements: REQ-SPK-017 to REQ-SPK-023; engine semantics: REQ-ENG-018 to REQ-ENG-025 and `specs/design.md` §5.43 and §5.44.

| Rule | Contract |
| --- | --- |
| One plan, two views | Flow and List edit the same unsaved workflow graph; the toolbar toggle only changes the view. An edit in either view appears in the other at once, without saving and without losing edits or undo history. A read-only plan shows read-only in both views. |
| Free DAG canvas | The workflow is any acyclic graph of assignment steps and gateway nodes, not restricted to series–parallel shapes; presets/templates remain available. Nodes are joined by directional edges with arrowheads; `Add gateway` sits with the Steps palette at the top right. |
| Palette, drag-to-morph and drop | The Steps palette at the top right lists the offered module cards. Dragging a card into the Flow canvas morphs it into the full step card with its general settings defaults filled. Drop on empty canvas → a new start step; drop on an arrow → the step is inserted between the arrow's two nodes; drop outside the canvas or Esc → cancel, nothing changed. A new step created by a drop or by `Add after` receives the module's defaults (REQ-SPK-019). |
| Layout move, connect and rewire | Dragging a card's header or grip moves it in the layout only; no dependency changes. Dragging a port connects it to another node; dragging an arrow end rewires that edge. A self-edge, a duplicate edge or a cycle is refused with a message and nothing changes. Undo and Redo step through the edits; Auto-layout repositions the cards without changing any dependency. |
| Keyboard and touch alternatives | Every drag action has a named alternative reachable by Tab: `Add after` (choose a module and add it after the selected node or on the selected arrow; with nothing selected it adds a start step — the form of dropping a palette card), `Connect to…` (choose the other end of a new edge from the selected node, or the new end of the selected edge — the form of dragging a port or an arrow end), `Move…` (move the selected card in the layout, or a List row within its readiness group) and `Remove` (remove the selected node or edge). Touch uses the same buttons and taps. |
| Simple cards and badges | At rest a card is simple and compact: step number/label, module icon, Title, executor and assignee summary, and the plain-text badges `START`, `VERIFY FIRST`, `OPTIONAL`, `SHARED`, plus `JOIN AND`, `JOIN XOR`, `JOIN OR` or `SPLIT AND`, `SPLIT XOR`, `SPLIT OR` when the selector applies. Badges are never colour alone. The detail overlay is the only detail surface (R-72); no general-setting field is shown inline on the card. |
| Detail overlay | Opens on pointer hover, keyboard focus or tap; closes when the pointer and focus both leave, on Esc, or on an outside tap; stays open while any field inside it has focus and while the pointer moves from the card into it. It does not move any node or edge or change the layout (same compact footprint, higher z-index) and flips left/up to stay inside the canvas when the card is at a canvas edge. Hover-open is suppressed while a drag is in progress. It is a non-modal popover, not a dialog; all its controls are reachable by Tab, operable on touch, and labelled. Edits apply to the composer draft at once; closing the overlay hides it and never discards typed values. Focus returns to the card or row that opened it on Esc. |
| General settings | Every assignment step shows the settings in the table below in its overlay; a shared step shows the shared-step variant and a gateway node shows gateway settings only (REQ-SPK-019). |
| Join and Split mode selectors | A Join mode selector appears only when the node has two or more incoming edges; a Split mode selector appears only when it has two or more outgoing edges. Each offers `AND` (default), `XOR`, `OR`. On an assignment step they are the same junction as a gateway on that node; on a gateway the kind itself is the mode and no second selector is shown. Adding a second edge makes the selector appear set to `AND`; removing edges down to one hides it and the saved mode is `AND`. Choosing `XOR` or `OR` as Split mode reveals the condition builder and decider/default-branch controls of the gateway editor for that node in the same structured form; choosing `AND` clears any branch condition and default branch (after confirmation when a condition exists) and hides the decider, so an `AND` split never carries a condition. |
| List view and readiness groups | The List view is the same plan. Rows are grouped by readiness level from `readinessLevels(graph)` (longest dependency path; level 0 is the `START STEPS` group; same-level nodes do not depend on each other and can run in parallel; the level is not an execution order). Every step and every gateway is one row; a shared step is one row with `SHARED`, its connected SPKs and per-SPK slice progress. Columns and badges are as on [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>). Start rows show `— none · start step`; gateway rows show kind, status and active branches. Rows regroup after every edit. |
| List display-only controls | Dragging a row reorders the display only within its own readiness group; crossing a group is refused and never creates or changes a dependency. `Move…` is its keyboard/touch alternative. Dropping a module palette card on the `START STEPS` group adds a start step. `Filter: All / My steps / Verify first / module` and `Group by: readiness level` change the display only. After an edit or regroup, focus stays on the edited row. |
| Dependency chips | In `Opens when (all)` each predecessor chip shows its gate (verified-first or on-submit) and `＋` opens the dependency editor; in `Feeds into` each successor chip and `＋` edits the other end. The editor is the same structured operation as `Connect to…`: choose a step or gateway of the plan (not the node itself; no duplicate) and, for a step predecessor, its `Next step opens` gate. Saving runs the graph validation (cycle, self-edge, duplicate, gateway arity, junction modes, AND join with a possibly inactive input, conditions) and refuses an invalid graph with the message at the offending chip/node; the rows then regroup. |
| Gateway editor | `Add gateway` opens [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) over the composer. Junction kind `AND`, `XOR` or `OR` with direction `split` or `join`. A split gateway has one input and two or more outgoing branches; a join gateway has one output and two or more incoming branches. A gateway has no work time, no executor or assignee and no step settings. After Save it is a diamond in Flow and a gateway row in List. On a step node with more than one incoming or outgoing edge the same Join/Split selectors appear in that node's detail overlay and condition editor. |
| XOR/OR split controls | Branch rows (one per outgoing edge), a decider role selector whose default is **Planner or System Admin** (configurable by the Planner; role rules may restrict who may decide; only the existing `spk.*` capabilities are used and no new role, capability or permission exists), one optional default-branch choice, and a condition builder per branch. The default branch is only pre-selected on the decider's form; it never activates a branch automatically. A branch with no condition is always true. |
| Condition builder | Structured rows of field, operator and value over the registered typed field catalogue (`spk.*`, `vehicle.*`, `history.*`, `stock.*`, `cost.*`, `step.<module>.<fieldKey>`), combined with `all`, `any`, `not`. Only operators allowed for the field's type are offered; `in`/`not_in` take a list of literals of the field's type. A preview shows the branch condition in words. There is no script editor, no free-text expression and no free-form code; an unknown field, a disallowed operator, a wrong value type or any free-form expression is refused at save. A condition can be edited only while the split is undecided and the plan is editable. |
| AND split and AND join | An `AND` split shows all branches always active, with no condition fields, no decider and no default branch. An `AND` join (gateway or step node) may not receive a branch that can be inactive from an upstream `XOR`/`OR` split; Save refuses it with the message "AND join can't take a branch that may be skipped. Change this join to OR or XOR, or make the incoming branch always active." naming the join node and the edge. Changing the join to `OR` or `XOR` makes the same graph valid. A condition, decider or default on an `AND` split is refused with "AND split always runs every branch. Conditions are only for XOR or OR splits." |
| Save validation | Save gateway, Save draft, Send revision and Submit for approval all run the same `validateDag` and `validateCondition` checks (`specs/design.md` §5.43 and §5.44). An invalid graph is not saved: the first invalid field or branch is focused, its message is shown beside it and in a summary next to the save button, and the typed input stays in the form. Precedence of Esc: cancel an active drag first, then close an open dialog, then close the detail overlay. |
| After the SPK runs | Both views show each gateway's status (`Locked`, `Pending`, `Needs_Decision`, `Done`), and for each split node the active branches and the not-taken branches, the decision source `Auto`, `Manual` or `Default`, the decider and time for a manual decision, and the condition result/decision snapshot on the decision detail; a held split shows `Needs_Decision` with no branch active. These are read-only. A recorded decision is final; no composer control re-opens or reverses it (REQ-ENG-021, REQ-SPK-022). |
| Keyboard and screen reader | Cards, rows, edges and gateway diamonds are reachable by Tab and expose text labels, not only colour: a card's accessible name carries its number, module, Title and badges; an edge names its from and to node, its gate or branch condition and its active/not-taken state; a gateway names its kind, status and active branches. The Flow/List toggle is a pressed-state control; the badge text is part of the accessible name. Enter/Space opens the overlay or editor. A polite live region announces add, insert, move, connect, rewire, remove, mode change and validation results. Focus is visible and stays on the edited card, row or control after an edit; after a removal it moves to the next row/card in the group, else the previous, else the palette. Touch targets are at least 44 × 44 px. |
| Motion and reduced motion | Existing DESIGN.md motion values only (feedback 100–200 ms; dialog fade about 300 ms): the dragged card lifts and fades, the drop target highlights, a dropped card settles in, the overlay and dialog fade in; no animation moves a node or edge for the overlay. With `prefers-reduced-motion: reduce` every transform animation is removed or replaced by a plain fade or an immediate change, `scroll-behavior` is auto, and the drag/preview/active/refused states stay visible without motion. Auto-layout jumps instead of animating. |

**General settings of an assignment step (REQ-SPK-019, R-14).**

| Setting | Control, default and rule |
| --- | --- |
| Title | Optional text label; default the module name; shown on the node, the step banner and the SPK document. A blank Title means the module name. |
| Executor role(s) | Toggle chips for the module's executor roles; all on for a new step; at least one is required at submit; the System Admin is always allowed. |
| Assignee | Optional picker of active named users who hold one of the step's executor roles; empty shows `Unassigned — the first executor who acts claims`; clearing returns it to unassigned. |
| Verified by | Verifier role: Planner (default) or System Admin as the role rules allow; the verifier cannot be the executor who submitted the last attempt (BR-03). |
| Optional | Checkbox, off by default; a verifier may skip the step with a reason; a skipped step satisfies successors and completion; not offered on a shared step. |
| Instructions / notes | Optional plain text for the executor; shown on the step; never evaluated as code. |
| Next step opens | `On_Submit` (default) or `After_Verified`; applies to all outgoing edges of the step; hidden on a sink step whose stored default is ignored; never shown on a gateway. |
| Join mode | `AND` (default), `XOR`, `OR`; shown only when the node has two or more incoming edges. |
| Split mode | `AND` (default), `XOR`, `OR`; shown only when the node has two or more outgoing edges. |
| Module-specific section | The module's step options and creation-section fields from its registry row (§5.31); a new module brings them without a composer change (REQ-REG-006). |
| Shared step | The shared-step settings of Plan D (one executor/verifier/assignee for the shared run, connected SPKs); Optional is not offered. |
| Gateway node | Gateway settings only: kind `AND`/`XOR`/`OR` plus split/join, decider role, default branch and conditions where applicable; no executor, assignee, Optional, Instructions or Next step opens. |

## 7.5 Shared components

Each component exists once and takes its data from the spec, never from literals.

| Component | Used in | Rule |
| --- | --- | --- |
| AppShell | Every web screen | Navigation by role with an icon per item, collapsible to an icon rail with the state saved per user, and the page header (7.2) |
| StepBanner | Every step screen | SPK number, plate, "Step n of N" and module, from the SPK's steps; the step's status and the module's icon from its registry row, and the hint of 7.2 when the screen supplies it; Back to SPK on a Locked step; the Returned and Paused notes sit above it; the pill shows Returned only on an Open step after a Return, and a paused or restarted In Progress step reads In progress (DEC-169, DEC-170) |
| StepTracker, StepCard | [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>), [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) | One card per step, in order, with status, the module and the executor, and one line of the current phase from the time events: waiting to start, working, paused with reason, submitted or verified by name and time, returned (only on an Open step after a Return), locked; WIB HH:MM:SS; the card of a step the user can open has the red outline and pulses twice when the SPK opens, with the pulse off under reduced motion (DEC-169, DEC-170) |
| StatusPill | Everywhere | Always a text label; the look per status is a style choice |
| ChassisMap | [`Placement`](<../../Design Artifact/steps/Placement.html#Placement>), [`Vehicles`](<../../Design Artifact/fleet/Vehicles.html#Vehicles>), [`ChassisLayouts`](<../../Design Artifact/settings/ChassisLayouts.html#ChassisLayouts>), [`MechanicMobilePlacement`](<../../Design Artifact/mobile/MechanicMobilePlacement.html#MechanicMobilePlacement>) | One component, drawn from the chassis layout; modes editable, read only, preview |
| ApprovalBlock | [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>), [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) | Two lines (creation, completion): stamp, name, role, time, Self-approved mark; the completion line also shows a waiting request (who and when) and a rejection with its reason; on the SPK document the two lines are the BMI system caps of DEC-171 in one APPROVAL block at the bottom, side by side in two columns (DEC-173, DEC-174) |
| SystemCap | [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) | The BMI system cap (DEC-171, DEC-172, DEC-174): a header with the action (EXECUTED, VERIFIED or APPROVED) and the context (Creation, Step n or Completion, and the SPK number), an empty wet-signature area in the middle, and the name, role, NIP and WIB time at the bottom (name, role, NIP, time in that DOM order); two columns per step (executor and verifier), and the creation and completion caps side by side in the bottom APPROVAL block (DEC-173); black and white, generated, no image, frozen by the completion snapshot; an empty cap shows `—` in its bar with the exact `— (not submitted yet)`, `— (not verified yet)`, `— (not approved yet)` or `— (not requested yet)` text and its signature area; the Self-approved and Self-verified marks print |
| AlertList | Dashboards, [`Vehicles`](<../../Design Artifact/fleet/Vehicles.html#Vehicles>) | Per alert "Create SPK" prefilled with vehicle and type |
| FileDrop | Invoices, photos, scans | One profile per slot; compresses on the device and shows the file states of REQ-FUP-007 (FileUploadStates) |
| ActionBar | Step screens and forms | Bottom, aligned right |
| ColumnChooser | Wide tables ([`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) first) | Show, hide, reorder; saved per user |
| [PhotoViewer](<../../Design Artifact/components/PhotoViewer.html#PhotoViewer>) | Every thumbnail: StepVerify, reviews, Vehicles, Tyres, Documents, mobile | One viewer for photos and PDFs, with zoom, previous and next, and file details (REQ-FUP-016) |
| PartAgeCard | [ApprovalReview](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>), [SupervisorMobileReview](<../../Design Artifact/mobile/SupervisorMobileReview.html#SupervisorMobileReview>) | One row per part item or tyre position the SPK replaces: last replaced, km and days used, normal life, life used %, Early failure flag (REQ-APR-011) |
| LocationField | [Mechanic](<../../Design Artifact/steps/Mechanic.html#Mechanic>), [MechanicMobileStep](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>), [Placement](<../../Design Artifact/steps/Placement.html#Placement>), [SettingsStooringRates](<../../Design Artifact/settings/SettingsStooringRates.html#SettingsStooringRates>) | The stooring area and its fee belong to the Mobilisasi step (its destination comes from the Report Breakdown or the Planner); the mechanic's location trail is recorded only while the Mobilisasi step is In\_Progress and shown only on StepVerify and the SPK detail to the Planner and System Admin (REQ-MBL-005, REQ-MBL-006) |
| Icon | Web navigation, mobile bottom bar, step cards, module chips, Settings home, vehicle tabs, add and back buttons | One outline icon set in one stroke weight. An icon always sits beside its text label, never alone, except in the collapsed navigation rail, where the label becomes a tooltip and the accessible name. Each assignment module has one fixed icon from its registry entry (Stock package, Part Purchase cart, Mechanic Action wrench, Part Replacement tyre, Document file), so a new module brings its own icon (REQ-REG-006). The mobile bottom bar shows an icon above each label, with a target of at least 48 px |
| Motion and feedback | Every web and mobile screen; ApprovalBlock decision on ApprovalReview, AmendmentReview, CompletionReview, StockOpnameApproval, TyreCountApproval, SupervisorMobileReview | Motion only acknowledges an action or explains a state change; there is no page-load choreography. Buttons depress when pressed; table rows, list cards and Settings items highlight on hover; inputs change border on hover and focus (100 to 200 ms). Pass and Fail switch at once and the What is wrong panel appears while any item is Fail. The step waiting for the current user pulses twice when the SPK opens, then rests. Dialogs fade in over their page (about 300 ms). On Approve, the approver's stamp is pressed into the stamp box with the time (about 450 ms) and Reject is disabled; this is the one authored moment. With reduced motion set on the device, movement is replaced by a plain fade and state changes stay visible. In the composer the dragged card lifts and fades, the drop target highlights and the dropped card settles in (feedback); the detail overlay and gateway dialog fade in without moving any node or edge, and reduced motion keeps every state as a plain fade or static change (REQ-SPK-020, REQ-SPK-022, §5.44) |
| WorkflowComposer | [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>), [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>), [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) | One plan, two views: the Flow DAG canvas and the List readiness groups edit the same unsaved graph; the toolbar Flow/List toggle, Undo, Redo, Auto-layout and Add gateway are shared; every drag has a keyboard/touch alternative and detail is never hover-only; Join/Split selectors default `AND` and appear only with more than one incoming/outgoing edge (REQ-SPK-018 to REQ-SPK-023, §7.4a) |
| StepDetailOverlay | [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>), [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>) | Opens on hover, keyboard focus or tap with the general settings of REQ-SPK-019; no node or edge moves and the layout does not shift; higher z-index and flips at canvas edges; closes on leave, Esc or outside tap and stays open while a field is focused; hover-open is suppressed during a drag; focus returns to the card or row (REQ-SPK-020, §7.4a) |
| ConditionBuilder | [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) and the detail overlay of a step node whose Split mode is `XOR` or `OR` | Structured rows of a registered typed field, an operator allowed for its type and a typed value, with `all`/`any`/`not` and a condition preview; only for `XOR`/`OR` splits; `AND` splits have no condition fields; no script editor or free-form code; errors are shown at the field/branch and in the dialog summary (REQ-SPK-022, REQ-ENG-020, REQ-ENG-025, §7.4a) |

A module's step screen opens through its registry entry (`ui_component`), so a new module appears in the SPK workspace without changing the shell.

## 7.6 Navigation and paging rules

| ID | Rule |
| --- | --- |
| NAV-1 | A step screen opens only from the SPK detail or from Open in [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>) or a dashboard, and Back returns to the SPK detail. |
| NAV-2 | Tabs change content inside the same page; they never open a new page. |
| NAV-3 | On master-detail pages the right side follows the selected row. |
| NAV-4 | Creation and edit forms are full pages \[A\]; confirmations and small actions are dialogs or side panels (7.2). |
| NAV-5 | A notification, an alert or a dashboard item opens the exact SPK, step, document or vehicle it names. |
| NAV-6 | Settings home → a setting → its page → back to Settings home. |
| NAV-7 | The Parts or Tyres choice in Inventory and the column choice per table are remembered per user. |
| NAV-8 | Links from tyre alerts open Inventory in Tyres mode. |
| NAV-9 | Navigation items, tabs and action controls follow the effective capability set from `GET /me` and the record's `allowedActions` (2.4, REQ-IAM-013, REQ-IAM-014), never the role name; a change to the matrix or the Planner approval switch shows on the next page load. Opening the URL of a hidden page shows the not-allowed page, because the server refuses its data. |

## 7.7 Working rules for the implementing agent

1. Build the data model (section 9) and business rules (section 5) first, then requirements in release order (section 10).
2. Place objects, divide pages and wire navigation as in 7.2 to 7.6 and the artboard of the screen.
3. Reproduce the artboard's visual design exactly (7.1, DEC-96): open it, match its layout, colours, type, spacing, radii, shapes, icons and states, and compare the built screen with it side by side before reporting the screen done. Re-create it in the app's own components and styles (DESIGN.md tokens); do not import the artboard's HTML, CSS or kit script, and do not copy its sample data.
4. If a control, field or rule is in the artifact but not in this spec, do not build its behaviour; list it as a question. If something is in this spec but not in the artifact, design it in the artifact's style in the nearest matching region and add it to the artifact.
5. Treat every \[A\] as buildable but keep it configurable or isolated, so the answer to its question in 11.2 ([history.md](history.md)) needs a small change.
6. After each screen, report the artboard it matches, any visual difference left and why, what came from the spec, the REQ and AC IDs covered, and any conflict found.

## 7.8 Brand (DEC-81)

The product name is **BMI Stooring System** on every screen, the browser tab, the mobile app name and launcher, the login screens and printed documents. The short form in tight places is "BMI Stooring". Red and gold below are taken from the BMI logo supplied by the client; petrol, petrol ink and mist complete the Petrol Complement palette (DEC-84); they live as tokens in packages/shared and are never typed as literals in a screen. The full design system (every color, type, radius and spacing token, the component rules and the do's and don'ts, under the north star "The Workshop Logbook") is recorded in DESIGN.md, delivered with the design canvas; agents read it before building a screen. Where DESIGN.md and this spec disagree, this spec wins.

| Token | Hex | Use | Rule |
| --- | --- | --- | --- |
| brand.primary | #AD2713 | Primary buttons, active navigation item, active tab, focus ring, the approval stamp | White text on it (contrast 6.8:1) |
| brand.primaryDark | #8A1D0C | Hover and pressed state of primary | White text on it |
| brand.gold | #C09D11 | Accent on dark surfaces only (app bar, mobile header, logo highlights) | Never as text or a thin line on white (contrast 2.6:1) |
| brand.petrol | #1F4E5F | Second colour, the complement of brand.primary: in-text links, info and In Progress pills (on a #DCEBEF tint), module and Settings icons, the first series of every chart | Carries information, never authority: never a primary button, never an error; red and petrol never swap roles |
| brand.ink | #14262E | Petrol ink: web side navigation, mobile header, dialog scrim (55%) | Logo sits on a white tile on this surface |
| brand.mist | #E6EFF1 | Selected row, info panels, soft highlight | Text in normal ink |
| status.danger | #B91C1C | Error, Act now, Rejected, destructive actions | Kept apart from brand.primary: a status always carries its text label (7.1), and destructive buttons are outlined with an explicit verb |

| Logo use | Rule |
| --- | --- |
| Web side navigation and mobile header | Full-colour logo on a white rounded tile, with the name beside it |
| Login and change password | Larger logo with the name, on the dark surface |
| SPK document and invoice PDF | Logo in grayscale beside the document title or company name, so it prints well in black and white |
| Favicon and app icon | The logo on white; minimum 48 px on the launcher |
| Never | Stretch, recolour, crop the letters, or put the logo directly on brand.primary |

## 7.11 Design-question decisions (DQ)

The Action map (7.9) marks a few controls with a DQ code where the earlier review left the behaviour open. This table closes them; each decision is binding like the rest of the spec, and the matching 7.9 rows carry the detail. A DQ shown as Deferred is intentionally out of Release 1.

| ID | Question | Decision |
| --- | --- | --- |
| DQ-01 | What does "Notification settings" in the user menu do? | It lives on the mobile `MobileProfile` screen (and the web user menu): per-channel and per-event toggles for push and in-app notices, saved per account. P1. |
| DQ-02 | "Forgot password?" on `WebLogin` — email reset or "ask your Access Manager"? | A password reset link is sent to the account's email through the email adapter, the one email Release 1 sends (DEC-102); the link opens a reset page and expires after a set time. The Access Manager can still issue a temporary password (REQ-IAM-009). |
| DQ-03 | The mobile "Profile" destination on every role's bottom bar. | One shared `MobileProfile` screen for every role: identity, notification settings (DQ-01), language, app and session info, Change password, Sign out. P1. |
| DQ-04 | The mobile "History" destination for the Mechanic and Supervisor/GM menus. | `MechanicMobileHistory` (the mechanic's past steps, returns, inspections and Report Breakdowns) and `SupervisorMobileHistory` (the Supervisor/GM's past approval decisions), read only, opening each record. P1. |
| DQ-05 | DashboardAdmin "Integrations" rows — are they clickable, and to where? | In Release 1 they show each integration's status as text and are not clickable (DEC-103). The `SettingsIntegrations` screen, where the System Admin connects WhatsApp, the Protrack/Cartrack odometer API and other external tools (credentials, enable or disable, a connection test), comes with those adapters: P1; no artboard yet, follows 7.2. |
| DQ-06 | Can the creator (or the rejector) cancel a Rejected SPK? | Yes, the creator can (DEC-101): a Rejected SPK stays Rejected with the rejector's note; its creator either edits and resubmits it (SM-SPK T5) or cancels it with a reason (T6). The rejector cannot revert the rejection. |
| DQ-07 | Who raises "Request amendment" on an SPK — the creator or the step executor? | The executor of the open step raises a change request when they disagree with the SPK creator's assignment design; it puts the SPK in Pending Amendment and the SPK creator (Planner or System Admin) receives and decides the amendment (REQ-CR-001, SM-SPK T8 to T10). The SPK creator never raises it against their own design. |
| DQ-08 | "Open trail on map" in `StepVerify` — which map, and is this employee tracking? | For a Mobilisasi step it opens, on an external map, the mechanic's location trail and destination. Since DEC-90 the trail is recorded only while the step is In\_Progress (not a continuous background feed and no longer a one-time capture on Mechanic Action); it is scoped to stooring verification, visible to Planner and System Admin only, with access logged, and the privacy handling of RSK-09 / UU PDP applies. |
| DQ-10 | The Field Coordinator's place in the Report Breakdown list. | Read only: it sends reports and follows them. Create SPK and Reject show only for the Planner and System Admin through `allowedActions`. The former "Complete and send to Planner" control is removed (DEC-109). |
| DQ-11 | The reject dialog of the Report Breakdown list. | Built as `RejectReport`: a required reason marks the report Rejected, cancels a linked Draft SPK, notifies the reporter and keeps the report in the vehicle history; nothing is billed. |
