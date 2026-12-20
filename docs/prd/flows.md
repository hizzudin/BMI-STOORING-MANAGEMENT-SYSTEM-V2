# 6. User flows by role and scenario

> Part of the BMI Stooring System spec (§6 user flows). Core rules, roles, state machines, business rules and decisions: [PRD.md](../../PRD.md). Section numbers and IDs are unchanged from the single-file PRD v2.4.


Each flow lists the screens of the design canvas in the order the user meets them, and names the requirements it exercises. Every web flow starts at [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) and lands on the role's dashboard; every mobile flow (R1 step 7 or P1, see 4.20) starts at [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>), whose menu follows the role. The bell in the page header opens [`NotificationCenter`](<../../Design Artifact/shell/NotificationCenter.html#NotificationCenter>) from any screen; in the mobile app the same notices also arrive as push notifications. The System Admin can run every flow of every operational role; where it decides its own work the stamp is marked Self-approved or Self-verified. In every step flow, opening a step leaves its form read only until the executor presses Start (or Start from an earlier time with a reason); a module that does not track work time, such as Part Replacement, has no Start and is editable while Open (SM-STEP, DEC-87, DEC-95).

## 6.1 Planner (web)

**FLW-PLN-01 Create a planned Surat Perintah Kerja** (REQ-SPK-001, REQ-SPK-004, REQ-SPK-017, REQ-SPK-018, REQ-SPK-024).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>).
2. Sidebar Surat Perintah Kerja → [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>) → "+ Create SPK" → [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>): title, target type (`Vehicle` default, or `Warehouse`, `Pool` or `Workshop` as in FLW-PLN-15), target, category, description; start from a preset or compose the workflow in the Flow or List view (FLW-PLN-12): the Steps palette offers only modules the selected target type allows, drag module cards from it or use `Add after`, add gateways, set each step's general settings (title, executor roles, assignee, verifier, optional, instructions, Next step opens, Join/Split modes) and fill its module details on the same screen. For a Stock step the module details include its source warehouse: one active Warehouse target (`step_config.source_warehouse_id`), required before the plan can be saved; the step cuts only that warehouse's stock (REQ-STK-003, REQ-INV-016, DEC-186).
3. Submit for approval. The SPK shows under the Pending approval tab of [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>); the Approvers are notified (FLW-APR-01).

**FLW-PLN-02 Create an SPK from an alert or a vehicle** (REQ-SPK-012, REQ-PM-003).

1. [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>) shows PM, tyre, part and document alerts → "Create SPK" → [`CreateSPKFromAlert`](<../../Design Artifact/spk/CreateSPKFromAlert.html#CreateSPKFromAlert>) with vehicle, source and the preset's steps filled.
2. Or Vehicles → [`VehicleOverview`](<../../Design Artifact/fleet/VehicleOverview.html#VehicleOverview>) → "Create SPK" → [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) with the vehicle filled.
3. Submit for approval, as in FLW-PLN-01.

**FLW-PLN-03 Rejected SPK** (REQ-SPK-007).

1. Notification "SPK rejected" → [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>), Rejected tab → [`SPKRejected`](<../../Design Artifact/spk/SPKRejected.html#SPKRejected>) shows the Approver's reason.
2. "Edit and resubmit" → [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) in edit mode → Submit → Pending\_Approval again; or cancel the draft.

**FLW-PLN-04 Plan the SPK on the maintenance schedule** (REQ-SCH-001 to REQ-SCH-004, REQ-SCH-008, REQ-SCH-009).

1. Sidebar Schedule → [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>).
2. Drag an SPK card from "Not on the schedule" onto a day; a day can hold several cards. The Field Coordinator is alerted (FLW-FC-02). When the SPK has an open Driver Call step, its Driver executor is also notified to accept or reject the announced day; the card shows the driver state (`Driver Call · Awaiting acceptance`).
3. A card whose day passed without completion is marked Missed by the daily job, flagged rolled-over / late and moved to the next day automatically, every day until the SPK is Completed or Cancelled; the Planner may still drag it to another day. The SPK itself never changes (BR-13, REQ-SCH-003, DEC-92). For a Driver Call step the move or Missed cancels the acceptance and the driver is notified again to accept for the new day (`REQ-SCH-009`); the schedule keeps no other rule on the SPK.

**FLW-PLN-05 Verify a submitted step** (REQ-ENG-005, REQ-ENG-007, REQ-ENG-022, REQ-ENG-024).

1. [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>) "To verify" or the notification → [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>).
2. Verify on a submitted step → [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>): evidence, lines, executor stamp, note.
3. Verify (stamp added) or Return to executor with a required note; the executor then sees [`StepReturned`](<../../Design Artifact/spk/StepReturned.html#StepReturned>) (FLW-MEC-04). A Return does not re-lock successors that already opened and a recorded split decision is not re-evaluated (`REQ-ENG-022`); a held `XOR`/`OR` split decision is made as in FLW-PLN-14.
4. A reversal raised in [`StockReversal`](<../../Design Artifact/steps/StockReversal.html#StockReversal>) (FLW-WHM-02) is verified the same way.
5. Completion stays disabled until every active step is Verified or Skipped, every active gateway is `Done` and every `XOR`/`OR` split at a step node is decided (`REQ-ENG-024`, FLW-PLN-07).

**FLW-PLN-06 Revise an SPK after a change request** (REQ-CR-003, REQ-CR-008, REQ-ENG-018).

1. Notification "Change request" → [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) shows Pending\_Amendment; later steps show [`StepLocked`](<../../Design Artifact/spk/StepLocked.html#StepLocked>).
2. "Revise" → [`CreateSPKRevision`](<../../Design Artifact/spk/CreateSPKRevision.html#CreateSPKRevision>): the requested change, the reason and the editable content. In R1 `CreateSPKRevision` keeps the existing ordered-step composer (the DAG composer is CreateSPK only; controller ruling R29); once TASK-611 adopts the DAG composer for amendments, the revision may also add, remove or rewire workflow edges, change Join/Split modes and add or remove gateway nodes under the existing plan-edit rules (`REQ-CR-003`, `REQ-CR-008`); a recorded junction decision is final, and a condition is editable only while its split is undecided and the plan is editable (FLW-PLN-13, TASK-611).
3. Send revision for approval → the Approver decides in [`AmendmentReview`](<../../Design Artifact/approvals/AmendmentReview.html#AmendmentReview>) (FLW-APR-02).

**FLW-PLN-07 Request completion** (REQ-ENG-006, REQ-ENG-024).

1. When every active assignment step is Verified or Skipped, every active gateway is `Done` and every `XOR`/`OR` split at a step node is decided (inactive branches are excluded), [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) enables "Request completion approval"; the request adds the SPK to the [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>) inbox under the Completion chip, and the card names who requested it.
2. The Approver decides in [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) (FLW-APR-03). After approval the SPK is Completed and [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) holds every stamp; a rejection with a reason keeps the SPK Pending Verification and tells the Planner.

**FLW-PLN-08 Maintain SPK presets and PM packages, with the System Admin** (REQ-REG-001, REQ-REG-007).

1. Settings → [`SettingsSPKPresets`](<../../Design Artifact/settings/SettingsSPKPresets.html#SettingsSPKPresets>): rename or deactivate presets. A preset's steps are changed by opening it in [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) (Edit steps in Create SPK) and saving it again with Save as preset, which adds a version.
2. Settings → [`SettingsPMPackages`](<../../Design Artifact/settings/SettingsPMPackages.html#SettingsPMPackages>): packages with a class column and a class filter, with intervals, tasks and the optional preset; the suggested parts come with the part item types (REQ-BSL-007, TASK-510) and the REQ-PM-002 seed with TASK-607 (DEC-164).

## 6.2 Mechanic (web or tablet, and mobile from R1 step 7)

**FLW-MEC-01 Do a Mechanic Action step, internal team** (REQ-MEC-001, REQ-MEC-002).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardMechanic`](<../../Design Artifact/dashboard/DashboardMechanic.html#DashboardMechanic>), "My steps" → Open. A step that is not open yet shows [`StepLocked`](<../../Design Artifact/spk/StepLocked.html#StepLocked>).
2. Start → [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>): team Internal, services from the catalog (fixed prices), at least one repair photo. The step asks no location and adds no stooring; that comes from the SPK's Mobilisasi step (REQ-MEC-009 retired, DEC-90).
3. Submit step → waits for verification (FLW-PLN-05).

**FLW-MEC-02 Repair at an outside workshop** (REQ-MEC-003).

1. In [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>) switch the team to External → [`MechanicExternal`](<../../Design Artifact/steps/MechanicExternal.html#MechanicExternal>): vendor, services and price, invoice image (required), photos.
2. Submit step.

**FLW-MEC-03 Part Replacement step** (REQ-PLC-002 to REQ-PLC-005).

1. [`DashboardMechanic`](<../../Design Artifact/dashboard/DashboardMechanic.html#DashboardMechanic>) → Open → [`Placement`](<../../Design Artifact/steps/Placement.html#Placement>): the chassis map with each position and its tyre. There is no Start or Pause: the form is editable while the step is Open, and the first change claims the step (DEC-95, REQ-ENG-017).
2. Replace: pick a position → [`PlacementReplace`](<../../Design Artifact/steps/PlacementReplace.html#PlacementReplace>): choose a tyre Issued to this SPK, set the old tyre's condition (Needs Retread, Worn Out or Back to stock = In Stock), tread and pressure. An owned tyre keeps its owning warehouse on every condition and returns there on Back to stock. A tyre with no owning warehouse (a Part Purchase-created tyre, `tyres.warehouse_id` NULL) that is demounted to ANY in-warehouse status — Needs Retread, Worn Out or Back to stock — requires choosing an active Warehouse target, which becomes its owning warehouse in the same action (R51, R53; a missing choice is refused `WAREHOUSE_REQUIRED`, a non-Warehouse or inactive one `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE`, nothing written); it never ends Needs Retread, Worn Out or In Stock with NULL, and the chosen warehouse's Tyres tab, status cards, tyre counts and pickers resolve it.
3. Rotate: [`PlacementRotate`](<../../Design Artifact/steps/PlacementRotate.html#PlacementRotate>): move tyres between positions.
4. Submit step.

**FLW-MEC-04 Returned step** (REQ-ENG-005).

1. Notification "Step returned" → [`StepReturned`](<../../Design Artifact/spk/StepReturned.html#StepReturned>) shows the verifier's note.
2. Start again → fix the content → Submit step again.

**FLW-MEC-05 The SPK content is wrong** (REQ-CR-001, REQ-CR-002).

1. Inside the open step → "Raise change request" → [`ChangeRequest`](<../../Design Artifact/spk/ChangeRequest.html#ChangeRequest>): what changes, requested change, reason.
2. Submit request → the SPK is Pending\_Amendment and later steps stay Locked until the Approver decides (FLW-PLN-06, FLW-APR-02).

**FLW-MEC-06 Mobile app (R1 step 7)** (REQ-MOB-002, REQ-BRK-001, REQ-MOB-010, DEC-98).

1. [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) → Mechanic menu → [`MechanicMobileHome`](<../../Design Artifact/mobile/MechanicMobileHome.html#MechanicMobileHome>) (the SPKs scheduled for today and assigned to the mechanic, Urgent first, rolled-over first within a level).
2. Open a step → [`MechanicMobileStep`](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>) (Mechanic Action), [`MechanicMobilePlacement`](<../../Design Artifact/mobile/MechanicMobilePlacement.html#MechanicMobilePlacement>) (Part Replacement), [`MechanicMobileCheck`](<../../Design Artifact/mobile/MechanicMobileCheck.html#MechanicMobileCheck>) (Part Check) or [`MobilisasiMobile`](<../../Design Artifact/mobile/MobilisasiMobile.html#MobilisasiMobile>) (Mobilisasi), same rules as FLW-MEC-01 to FLW-MEC-03, FLW-MEC-08 and FLW-MEC-09 → Submit.
3. Report → [MobileReportBreakdown](<../../Design Artifact/mobile/MobileReportBreakdown.html#MobileReportBreakdown>): pick the vehicle, write the finding note, add photos, choose the urgency → Send; the location is captured by the phone. No work starts from the report (FLW-PLN-11). Inspection → FLW-MEC-11.

## 6.3 Warehouse Manager (web)

**FLW-WHM-01 Issue parts and tyres for an SPK** (REQ-STK-001 to REQ-STK-004, REQ-STK-006, REQ-STK-009, REQ-STK-011, REQ-INV-015 to REQ-INV-019).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardWarehouse`](<../../Design Artifact/dashboard/DashboardWarehouse.html#DashboardWarehouse>), "My steps" → Open → [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>). The step names its **source warehouse**, configured by the Planner or System Admin in the composer (`step_config.source_warehouse_id`, an active Warehouse target); the Warehouse Manager is assigned to that warehouse in `warehouse_users` or is the System Admin (REQ-INV-015). The banner shows the SPK's target; the form shows the source warehouse.
2. Start → "In stock" per line is the source warehouse's `warehouse_parts.stock_qty`, and the unit price is that warehouse's moving average. For each line on the SPK list enter the quantity used; for each tyre line on a Vehicle-target SPK choose a tyre In Stock in the source warehouse by code and serial number (`tyres.warehouse_id` = source warehouse) and not In Transit on an `In_Transit` Stock Transfer; a tyre In Transit is not offered or accepted. When that warehouse's stock is short, issue what is on hand there and confirm the shortfall: a Part Purchase step is added after this step with the missing quantity of the source warehouse as its hint (REQ-STK-004). Stock of another warehouse never counts toward availability.
3. Parts bought outside: [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) step. Its lines are the parts the Planner or System Admin listed on the SPK, picked from the parts catalog; the buyer types only the quantity bought and the unit price, sees each line total and the grand total at once to check against the receipt, and adds the receipt photo. No part can be added; the stock and stock card of every warehouse stay unchanged (REQ-PUR-002, REQ-PUR-003, REQ-PUR-006, DEC-62, DEC-63).
4. If the list is wrong → "Raise change request" → [`ChangeRequest`](<../../Design Artifact/spk/ChangeRequest.html#ChangeRequest>) (FLW-MEC-05).
5. Submit step → one Goods Issue with `warehouse_id` = the source warehouse (and the SPK's target as before, REQ-SPK-026) is written in one transaction; only that warehouse's stock goes down at its moving average cost and only its stock card rows are written; the chosen tyres of that warehouse become Issued and the cost lands on the SPK. A part line whose quantity exceeds the source warehouse's stock refuses the whole submit and nothing changes; a Warehouse Manager not assigned to the source warehouse is refused with `WAREHOUSE_NOT_ASSIGNED`.

**FLW-WHM-02 Reverse an issue after submit** (REQ-STK-008, REQ-INV-015, REQ-INV-018).

1. [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) → step 1 Stock → "Reverse issue" → [`StockReversal`](<../../Design Artifact/steps/StockReversal.html#StockReversal>) by a Warehouse Manager assigned to the source warehouse of the original issue (or the System Admin): the form shows that warehouse; lines, quantities, reason.
2. Submit → a Planner or System Admin verifies (FLW-PLN-05) → the stock returns to that same source warehouse at the unit cost of the issue and any Issued tyre returns to In Stock in that warehouse; the cost returns to the SPK.

**FLW-WHM-03 Goods Receipt, no approval** (REQ-INV-004, REQ-INV-005, REQ-INV-009, REQ-INV-015 to REQ-INV-019).

1. Inventory → [`GoodsReceipts`](<../../Design Artifact/inventory/GoodsReceipts.html#GoodsReceipts>) → "+ Goods Receipt" → [`GoodsReceiptForm`](<../../Design Artifact/inventory/GoodsReceiptForm.html#GoodsReceiptForm>): choose the warehouse (required; an active Warehouse target assigned to the signed-in Warehouse Manager, any active one for the System Admin; the main warehouse is pre-selected only when it is listed), supplier, invoice, lines → Post receipt. Only that warehouse's stock and moving average update at once and only its stock card rows are written; a changed rack becomes the rack of the part in that warehouse. "Save draft" keeps an incomplete receipt, which every holder of `inventory.manage` assigned to its warehouse can open, finish or delete (DEC-179). A post without a warehouse is refused with `WAREHOUSE_REQUIRED`; one naming an inactive or unassigned warehouse with `WAREHOUSE_INACTIVE` or `WAREHOUSE_NOT_ASSIGNED`, and nothing is written.
2. Open a posted receipt → [`GoodsReceiptDetail`](<../../Design Artifact/inventory/GoodsReceiptDetail.html#GoodsReceiptDetail>), which shows its warehouse.
3. A mistake → "GR correction" → [`GRCorrection`](<../../Design Artifact/inventory/GRCorrection.html#GRCorrection>): pick the line, correct its quantity, its unit price or both, give a reason and, if there is one, the corrected invoice → Post. The correction changes only the receipt's warehouse; the receipt shows the corrected figures and lists the correction (DEC-179). A stock opname or opening balance of that warehouse still undecided or later than the receipt blocks a quantity correction; one of another warehouse does not.
4. A GR correction that brings a warehouse/SKU to or below that warehouse's reorder point raises a Low Stock alert for the Warehouse Managers assigned to that warehouse: the bell shows it, its title is `Low stock: <part name>`, its body names the warehouse with the SKU, quantity and reorder point, and a click opens the part page with that warehouse selected (DEC-181, DEC-182, REQ-INV-019).

**FLW-WHM-04 Parts master and stock card** (REQ-INV-002, REQ-INV-003, REQ-INV-007, REQ-INV-008, REQ-INV-016, REQ-INV-017, REQ-INV-020).

1. [`Inventory`](<../../Design Artifact/inventory/Inventory.html#Inventory>) → pick the warehouse in the warehouse selector → "+ Add part" → [`AddPart`](<../../Design Artifact/inventory/AddPart.html#AddPart>) (the global part master; a new part has no stock, reorder point or rack in any warehouse); select a part → [`PartDetail`](<../../Design Artifact/inventory/PartDetail.html#PartDetail>) shows the selected warehouse's on hand, average cost, reorder point and rack → Edit → [`PartEdit`](<../../Design Artifact/inventory/PartEdit.html#PartEdit>): global master fields, and for the chosen warehouse its reorder point and rack. A part can be deactivated only when its quantity is 0 in every warehouse, no dispatched Stock Transfer line of it is in transit, and no open SPK, draft receipt, open stock opname or waiting return names it → [`PartDeactivate`](<../../Design Artifact/inventory/PartDeactivate.html#PartDeactivate>) lists the warehouses that still hold stock and refuses while any does; it stays listed as Inactive and can be activated again on Edit part (activating alerts each warehouse/SKU that is low to its assigned Warehouse Managers). A Warehouse Manager sees only assigned warehouses.
2. [`StockCard`](<../../Design Artifact/inventory/StockCard.html#StockCard>) of one warehouse and one part (from the tab, or with "Open stock card" on Inventory and PartDetail), every movement of that warehouse or one period → Export → [`StockCardExport`](<../../Design Artifact/inventory/StockCardExport.html#StockCardExport>): the chosen warehouse, one part, a category or all parts, period, types, columns, xlsx or CSV (DEC-180). The card and export show that warehouse's running balance and average cost and its opening and closing balance.

**FLW-WHM-05 Stock opname (standalone route)** (REQ-INV-010, REQ-INV-011, REQ-INV-015, REQ-INV-018, REQ-INV-030).

1. Inventory → warehouse selector → [`StockOpname`](<../../Design Artifact/inventory/StockOpname.html#StockOpname>): choose the warehouse (required; assigned to the counting Warehouse Manager), then one document for that warehouse with many rows (its system quantity, counted quantity, reason when different; the rack filter narrows rows inside that warehouse) → Submit for approval.
2. The Approver decides in [`StockOpnameApproval`](<../../Design Artifact/approvals/StockOpnameApproval.html#StockOpnameApproval>) (FLW-APR-04); the preview and review show the warehouse, and approval adjusts that warehouse's stock and card only.
3. Rejected → notification → [`StockOpnameReturned`](<../../Design Artifact/inventory/StockOpnameReturned.html#StockOpnameReturned>) with the reason → fix → Submit again. The standalone route stays per warehouse; the Stock Opname step of an SPK is a separate route (FLW-WHM-13, FLW-PLN-20; DEC-191).

**FLW-WHM-06 Receive tyres** (REQ-TYR-006, REQ-INV-015, REQ-INV-018).

1. Inventory → [`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) → choose the warehouse → "Receive tyres" → [`ReceiveTyres`](<../../Design Artifact/inventory/ReceiveTyres.html#ReceiveTyres>), receipt type New tyres, warehouse field (required; an active warehouse assigned to the actor), source Supplier (invoice required) or Existing (tyres already owned at go-live) → Confirm receipt. Each tyre becomes In Stock in that warehouse with a generated code, `warehouse_id` equal to that warehouse and its rack there.
2. Receipt type Retread return → [`RetreadReceipt`](<../../Design Artifact/inventory/RetreadReceipt.html#RetreadReceipt>) for the dispatch's warehouse (FLW-WHM-07).

**FLW-WHM-07 Retread** (REQ-TYR-008, REQ-TYR-009, REQ-INV-018).

1. [`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) → choose the warehouse → select tyres of that warehouse with status Needs Retread → "Send to retread" → [`RetreadDispatch`](<../../Design Artifact/inventory/RetreadDispatch.html#RetreadDispatch>): vendor, delivery note → Confirm dispatch. The dispatch names that warehouse in `retread_orders.warehouse_id`; a tyre In Transit on an `In_Transit` Stock Transfer is not offered. The tyres become On Retread and keep their owning warehouse.
2. Follow open dispatches of that warehouse in [`RetreadList`](<../../Design Artifact/inventory/RetreadList.html#RetreadList>) → [`RetreadDispatchDetail`](<../../Design Artifact/inventory/RetreadDispatchDetail.html#RetreadDispatchDetail>).
3. When tyres come back → "Receive" on the dispatch → [`RetreadReceipt`](<../../Design Artifact/inventory/RetreadReceipt.html#RetreadReceipt>), whose `tyre_receipts.warehouse_id` is the warehouse of that dispatch: per tyre Accepted (In Stock in that warehouse with `tyres.warehouse_id` = it, retread count +1), Rejected (Scrapped, reason) or Not returned yet.

**FLW-WHM-08 Tyre condition and list** (REQ-TYR-004, REQ-TYR-005, REQ-TYR-010, REQ-INV-018).

1. [`Tyres`](<../../Design Artifact/inventory/Tyres.html#Tyres>) → choose the warehouse; the eight status cards, the list and the open-dispatch strip show that warehouse's tyres only; the status cards exclude every tyre In Transit on an `In_Transit` Stock Transfer, the list shows it as In Transit and shows no tyre with `warehouse_id` NULL. Select a tyre → "Worn out" → [`TyreWornOut`](<../../Design Artifact/inventory/TyreWornOut.html#TyreWornOut>), or "Scrap" → [`TyreScrap`](<../../Design Artifact/inventory/TyreScrap.html#TyreScrap>) (final, reason required); neither action is offered for an In-Transit tyre.
2. Column chooser → [`TyreColumns`](<../../Design Artifact/inventory/TyreColumns.html#TyreColumns>) (the warehouse column can be shown).

**FLW-WHM-09 Tyre count** (REQ-TYR-011, REQ-TYR-012, REQ-INV-018).

1. Tyres → choose the warehouse → Tyre count → [`TyreCount`](<../../Design Artifact/inventory/TyreCount.html#TyreCount>): the count names that warehouse in `tyre_counts.warehouse_id` and lists only its tyres (In_Stock, Needs_Retread, Worn_Out with `tyres.warehouse_id` equal to it, and excluding every tyre In Transit on an `In_Transit` Stock Transfer); Found or Missing per tyre, a reason and note for each missing one → Submit for approval.
2. The Approver decides in [`TyreCountApproval`](<../../Design Artifact/approvals/TyreCountApproval.html#TyreCountApproval>) (FLW-APR-04); approved missing tyres of that warehouse get status Lost, and no other warehouse's tyres or any tyre In Transit on an `In_Transit` Stock Transfer change. A returned count uses the [`StockOpnameReturned`](<../../Design Artifact/inventory/StockOpnameReturned.html#StockOpnameReturned>) layout.

## 6.4 Supervisor and GM (web, mobile from P1)

**FLW-APR-01 Approve SPK creation** (REQ-SPK-005 to REQ-SPK-007, REQ-APR-004, REQ-ENG-023).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`Dashboard`](<../../Design Artifact/dashboard/Dashboard.html#Dashboard>) "Needs my action", or the notification → [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>), Surat Perintah Kerja tab, chip Creation.
2. Select the SPK → "Open review" → [`ApprovalReview`](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>).
3. Approve: the stamp is added, the SPK becomes Active, its steps and gateways are frozen and every start step opens (step 1 in a linear plan; start steps `1a`, `1b`, … when there are several, `REQ-ENG-023`), while the other steps and gateways stay Locked. Or Reject with a required reason: the SPK becomes Rejected and goes back to its creator (FLW-PLN-03).

**FLW-APR-02 Approve an amendment** (REQ-CR-004, REQ-CR-005).

1. [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>), chip Amendment → [`AmendmentReview`](<../../Design Artifact/approvals/AmendmentReview.html#AmendmentReview>): current and proposed content side by side, reason.
2. Approve revision (the amendment number goes up and the step resumes with the new content) or Reject (the original content stays and the step resumes).

**FLW-APR-03 Approve completion** (T13, T14 of SM-SPK, REQ-ENG-006, REQ-ENG-024).

1. [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>), chip Completion → [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>): verified steps, evidence, cost, stamps and the junction decisions of the workflow graph. When a still-Issued tyre has no owning warehouse (a Part Purchase-created tyre, `tyres.warehouse_id` NULL), the decision card requires choosing an active Warehouse target for each such tyre before Approve completion; an owned still-Issued tyre returns to its owning warehouse with no chooser (R51, R53). For an SPK with a verified `Stock_Opname` step the `Stock Opname — <sa_number>` card shows the counted/uncounted summary and every counted line's system quantity, physical quantity, variance, reason code and note, and states that approving completion posts the counted variances to the SPK's target warehouse.
2. Approve (only when every active assignment step is Verified or Skipped, every active gateway is `Done` and every `XOR`/`OR` split at a step node is decided; inactive branches are excluded, `REQ-ENG-024`): the SPK is Completed, the completion stamp is added, the vehicle status is recalculated and [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) is final. Releasing still-Issued tyres sets an owned tyre In Stock in its owning warehouse; each unowned tyre uses the chosen active Warehouse target and the same transaction sets In Stock (event Released) and `warehouse_id` (R51, R53; `WAREHOUSE_REQUIRED` when missing, `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE` for a bad choice, nothing written, never In Stock with NULL). Reject with reason: the SPK stays Pending\_Verification, the request is withdrawn and the Planner is notified.

**FLW-APR-04 Approve warehouse documents** (REQ-APR-003, REQ-APR-004, REQ-INV-011, REQ-TYR-012, REQ-INV-015).

1. [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>) → Warehouse tab → [`ApprovalsWarehouse`](<../../Design Artifact/approvals/ApprovalsWarehouse.html#ApprovalsWarehouse>). Every waiting row names the warehouse of its sheet or count; the Approver is not limited by `warehouse_users` (that scope binds Warehouse Manager actions and views).
2. A stock opname → [`StockOpnameApproval`](<../../Design Artifact/approvals/StockOpnameApproval.html#StockOpnameApproval>); a tyre count → [`TyreCountApproval`](<../../Design Artifact/approvals/TyreCountApproval.html#TyreCountApproval>). The preview and review show that warehouse.
3. Approve (the stock, average-cost calculation or tyre status of that warehouse is adjusted) or Reject with reason (back to Draft, marked Returned: FLW-WHM-05, FLW-WHM-09). No other warehouse changes.
4. This tab lists only standalone stock opname sheets (`approval_route = 'Standalone'`) and tyre counts. A Stock Opname step of an SPK never appears here, in its badge or in the dashboard count and is never approved in [`StockOpnameApproval`](<../../Design Artifact/approvals/StockOpnameApproval.html#StockOpnameApproval>): it is decided only in the SPK completion approval (FLW-PLN-20, step 3 of FLW-APR-03; REQ-INV-030).

**FLW-APR-05 Cancel an SPK** (REQ-SPK-008).

1. [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) → "Cancel SPK" → [`CancelSPK`](<../../Design Artifact/spk/CancelSPK.html#CancelSPK>): reason (required); posted issues are reversed and Issued tyres return to In Stock first — an owned tyre to its owning warehouse, and each Part Purchase-created still-Issued tyre with `tyres.warehouse_id` NULL to a required chosen active Warehouse target in the cancel dialog, set together with In Stock (event Released) in the same transaction (R51, R53; `WAREHOUSE_REQUIRED` when missing, `WAREHOUSE_INVALID`/`WAREHOUSE_INACTIVE` for a bad choice, nothing written, never In Stock with NULL).
2. Confirm → the SPK shows Cancelled in [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>).

**FLW-APR-06 Look back and follow up** (REQ-APR-007, REQ-RPT-001, REQ-SCH-005).

1. [`ApprovalsHistory`](<../../Design Artifact/approvals/ApprovalsHistory.html#ApprovalsHistory>): past decisions with reasons and stamps.
2. [`Reports`](<../../Design Artifact/reports/Reports.html#Reports>) → [`ReportsMaintenance`](<../../Design Artifact/reports/ReportsMaintenance.html#ReportsMaintenance>), [`ReportsTyres`](<../../Design Artifact/reports/ReportsTyres.html#ReportsTyres>), [`ReportsInventory`](<../../Design Artifact/reports/ReportsInventory.html#ReportsInventory>) (P1).
3. [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>), view only.

**FLW-APR-07 Mobile app (P1)** (REQ-MOB-005).

1. [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) → Supervisor/GM menu → [`SupervisorMobileHome`](<../../Design Artifact/mobile/SupervisorMobileHome.html#SupervisorMobileHome>) lists every waiting item.
2. Tap an item → [`SupervisorMobileReview`](<../../Design Artifact/mobile/SupervisorMobileReview.html#SupervisorMobileReview>) → Approve, or Reject with a reason; same rules as FLW-APR-01 to FLW-APR-04.
3. Fleet → [`SupervisorMobileFleet`](<../../Design Artifact/mobile/SupervisorMobileFleet.html#SupervisorMobileFleet>): status counts and vehicles that need attention.

## 6.5 System Admin (web)

**FLW-SA-01 Add a vehicle with its first data** (REQ-VEH-002, REQ-DOC-008, REQ-BSL-001, REQ-BSL-002).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardAdmin`](<../../Design Artifact/dashboard/DashboardAdmin.html#DashboardAdmin>) → Vehicles → [`Vehicles`](<../../Design Artifact/fleet/Vehicles.html#Vehicles>) → "+ Add vehicle" → [`AddVehicle`](<../../Design Artifact/fleet/AddVehicle.html#AddVehicle>): plate, class and chassis layout, odometer and the first documents.
2. "Save and add parts" → [`PartsBaseline`](<../../Design Artifact/fleet/PartsBaseline.html#PartsBaseline>): last replacement of each part item and the tyres already mounted (received first with [`ReceiveTyres`](<../../Design Artifact/inventory/ReceiveTyres.html#ReceiveTyres>), source Existing) → Save baseline.
3. The vehicle is Active, or Blocked while a required document is Missing.

**FLW-SA-02 Documents** (REQ-DOC-006 to REQ-DOC-009, REQ-DOC-011).

1. [`Documents`](<../../Design Artifact/documents/Documents.html#Documents>) or [`VehicleDocuments`](<../../Design Artifact/fleet/VehicleDocuments.html#VehicleDocuments>) → "+ Add document" → [`AddDocument`](<../../Design Artifact/documents/AddDocument.html#AddDocument>) for a document never entered; "View scan" → [`DocumentScan`](<../../Design Artifact/documents/DocumentScan.html#DocumentScan>).
2. A wrong number or date before the first renewal SPK → "Correct entry" → [`DocumentCorrectEntry`](<../../Design Artifact/documents/DocumentCorrectEntry.html#DocumentCorrectEntry>) with a reason.
3. Renewal: the Document SPK drafted at Warning is approved (FLW-APR-01) → the System Admin opens the Document step and presses Start → [`DocStep`](<../../Design Artifact/steps/DocStep.html#DocStep>): new number, dates, scan, cost, receipt → Submit → verified (FLW-PLN-05) → the block is lifted.
4. Document types → [`DocumentTypes`](<../../Design Artifact/settings/DocumentTypes.html#DocumentTypes>).

**FLW-SA-03 Keep a vehicle up to date** (REQ-VEH-003 to REQ-VEH-008, REQ-BSL-005).

1. [`VehicleOverview`](<../../Design Artifact/fleet/VehicleOverview.html#VehicleOverview>) → "Edit vehicle" → [`VehicleEdit`](<../../Design Artifact/fleet/VehicleEdit.html#VehicleEdit>) (class and layout only when no tyre is mounted and no SPK is open).
2. [`VehicleOdometer`](<../../Design Artifact/fleet/VehicleOdometer.html#VehicleOdometer>): record a manual reading; a jump above 1.500 km per day warns. A wrong reading → "Void" → [`OdometerVoid`](<../../Design Artifact/fleet/OdometerVoid.html#OdometerVoid>) with a reason.
3. [`VehicleSPKHistory`](<../../Design Artifact/fleet/VehicleSPKHistory.html#VehicleSPKHistory>) for past SPKs and cost.
4. Chassis and parts tab → "Correct baseline" → [`BaselineCorrect`](<../../Design Artifact/fleet/BaselineCorrect.html#BaselineCorrect>) while no SPK has touched the part.
5. Sold or out of service → [`VehicleDeactivate`](<../../Design Artifact/fleet/VehicleDeactivate.html#VehicleDeactivate>) (no open SPK).

**FLW-SA-04 Enter driver data in release 1** (REQ-PM-004, REQ-BRK-001, REQ-BRK-009).

1. Vehicles → Inspections tab → [`VehicleInspections`](<../../Design Artifact/fleet/VehicleInspections.html#VehicleInspections>).
2. "+ Record inspection" → [AdminInspectionForm](<../../Design Artifact/fleet/AdminInspectionForm.html#AdminInspectionForm>) for the named driver; a Fail needs photo, description and urgency and raises a Report Breakdown, never a draft (REQ-BRK-009).
3. "Report breakdown" → [AdminBreakdownForm](<../../Design Artifact/fleet/AdminBreakdownForm.html#AdminBreakdownForm>) for the named driver: location, note, photos, urgency. It keeps a report for the Planner (FLW-PLN-11). An Urgent one also drafts an SPK with one Mobilisasi step at the location and shows the Planners the pop-up (REQ-BRK-003, REQ-BRK-004).

**FLW-SA-05 Master data** (REQ-REG-001, REQ-MEC-005, REQ-PLC-013, REQ-DOC-002, REQ-BSL-007, REQ-PM-006, REQ-TYR-003, REQ-SPK-025).

1. [`Settings`](<../../Design Artifact/settings/Settings.html#Settings>) → [`SettingsSPKPresets`](<../../Design Artifact/settings/SettingsSPKPresets.html#SettingsSPKPresets>), [`SettingsServiceCatalog`](<../../Design Artifact/settings/SettingsServiceCatalog.html#SettingsServiceCatalog>), [`ChassisLayouts`](<../../Design Artifact/settings/ChassisLayouts.html#ChassisLayouts>), [`DocumentTypes`](<../../Design Artifact/settings/DocumentTypes.html#DocumentTypes>), [`SettingsPartItemTypes`](<../../Design Artifact/settings/SettingsPartItemTypes.html#SettingsPartItemTypes>), [`SettingsPMPackages`](<../../Design Artifact/settings/SettingsPMPackages.html#SettingsPMPackages>), `SettingsAlertRules, SettingsAlertThresholds`, [`SettingsTyreStatuses`](<../../Design Artifact/settings/SettingsTyreStatuses.html#SettingsTyreStatuses>), [`SettingsTargets`](<../../Design Artifact/settings/SettingsTargets.html#SettingsTargets>) (FLW-SA-11, also maintained by the Planner holding `targets.manage`).
2. Each page saves with its own audit record.

**FLW-SA-06 Oversight** (REQ-DSH-005, REQ-IAM-007).

1. [`DashboardAdmin`](<../../Design Artifact/dashboard/DashboardAdmin.html#DashboardAdmin>): every role's waiting work and alerts.
2. [`AuditLog`](<../../Design Artifact/access/AuditLog.html#AuditLog>): every change with user and time; self-approvals and self-verifications are flagged.
3. The System Admin can run any flow above; it never opens Users and roles.

## 6.6 Access Manager (web)

**FLW-AM-01 Create an account** (REQ-IAM-002).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`UsersRoles`](<../../Design Artifact/access/UsersRoles.html#UsersRoles>) (the Access Manager's own area; no dashboard and no Settings) → "+ New account" → [`AMAccountForm`](<../../Design Artifact/access/AMAccountForm.html#AMAccountForm>): name, email, one role → Save.

**FLW-AM-02 Change a role or its permissions** (REQ-IAM-002, REQ-IAM-005).

1. [`UsersRoles`](<../../Design Artifact/access/UsersRoles.html#UsersRoles>) → select the account → [`AMAccountForm`](<../../Design Artifact/access/AMAccountForm.html#AMAccountForm>) → change the role → Save.
2. Roles and permissions tab → [`AMRolesPermissions`](<../../Design Artifact/access/AMRolesPermissions.html#AMRolesPermissions>): switch the screens and actions a role has; locked cells cannot change.

**FLW-AM-03 Move the System Admin role** (REQ-IAM-004).

1. [`UsersRoles`](<../../Design Artifact/access/UsersRoles.html#UsersRoles>) → "Move System Admin role" → choose another active account, give a reason → confirm.
2. The new account becomes System Admin, the old one loses the role, and one audit record is written.

**FLW-AM-04 Lock, unlock or deactivate an account** (REQ-IAM-001, REQ-IAM-002).

1. [`UsersRoles`](<../../Design Artifact/access/UsersRoles.html#UsersRoles>) → select the account → [`AMAccountForm`](<../../Design Artifact/access/AMAccountForm.html#AMAccountForm>) → Unlock (after failed sign-ins) or Deactivate. The System Admin account cannot be deactivated while it holds the role.

**FLW-AM-05 Review access changes** (REQ-IAM-007).

1. Access history tab → [`AMAccessHistory`](<../../Design Artifact/access/AMAccessHistory.html#AMAccessHistory>); full trail → [`AuditLog`](<../../Design Artifact/access/AuditLog.html#AuditLog>).

## 6.7 Driver (mobile, R1 step 7)

Until the mobile app ships in R1 step 7, the System Admin enters inspections and Report Breakdowns for the driver (FLW-SA-04). Every report appears in the Report Breakdown list of the Planner, System Admin and Field Coordinator (FLW-PLN-11).

**FLW-DRV-01 Daily inspection** (REQ-MOB-003, REQ-PM-004).

1. [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) → Driver menu → [`DashboardDriver`](<../../Design Artifact/mobile/DashboardDriver.html#DashboardDriver>): my vehicle, its status and document reminders.
2. Inspection → [MobileInspection](<../../Design Artifact/mobile/MobileInspection.html#MobileInspection>): Pass or Fail per item, odometer; a Fail needs a photo, a description and an urgency → Submit.
3. A Fail raises a Report Breakdown for the Planner (FLW-PLN-11); it never drafts an SPK and never shows the pop-up (REQ-BRK-009).

**FLW-DRV-02 Report Breakdown** (REQ-MOB-003, REQ-BRK-001 to REQ-BRK-004).

1. [DashboardDriver](<../../Design Artifact/mobile/DashboardDriver.html#DashboardDriver>) → "Report breakdown" → [MobileReportBreakdown](<../../Design Artifact/mobile/MobileReportBreakdown.html#MobileReportBreakdown>): the vehicle is already filled and the location is captured by the phone; write the finding note, add photos, choose the urgency → Send.
2. Normal, Low or High: the report waits for the Planner (FLW-PLN-11). Urgent: the system also drafts an SPK with exactly one Mobilisasi step at the captured location, and every Planner gets the blocking pop-up (REQ-BRK-003, REQ-BRK-004, DEC-90, DEC-91).
3. History shows the status of the report and any rejection reason.

**FLW-DRV-03 Odometer** (REQ-MOB-003, REQ-VEH-005).

1. [`DashboardDriver`](<../../Design Artifact/mobile/DashboardDriver.html#DashboardDriver>) → "Record odometer" → [`DriverOdometer`](<../../Design Artifact/mobile/DriverOdometer.html#DriverOdometer>) → Save; a reading lower than the last one is refused, a jump above 1.500 km per day warns.

**FLW-DRV-04 History** (REQ-MOB-003, REQ-DOC-012).

1. History → [`DriverHistory`](<../../Design Artifact/mobile/DriverHistory.html#DriverHistory>): past inspections, breakdowns and readings.
2. A Blocked vehicle shows a reminder on [`DashboardDriver`](<../../Design Artifact/mobile/DashboardDriver.html#DashboardDriver>) not to operate it.

## 6.8 Field Coordinator (web and mobile)

**FLW-FC-01 Check which vehicles can go on trips** (REQ-DSH-006, REQ-DOC-005).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardDispatcher`](<../../Design Artifact/dashboard/DashboardDispatcher.html#DashboardDispatcher>): Active, Repair and Blocked counts, vehicles that are not available with the reason and planned day, today's workshop list.
2. Open a vehicle → [`VehicleOverview`](<../../Design Artifact/fleet/VehicleOverview.html#VehicleOverview>) and [`VehicleDocuments`](<../../Design Artifact/fleet/VehicleDocuments.html#VehicleDocuments>), read only.

**FLW-FC-02 Follow the maintenance schedule** (REQ-SCH-004, REQ-SCH-005).

1. Schedule → [`ScheduleDispatcher`](<../../Design Artifact/schedule/ScheduleDispatcher.html#ScheduleDispatcher>): the Planner's calendar, read only; cards cannot be moved.
2. A card placed, moved or missed → notification → [`NotificationCenter`](<../../Design Artifact/shell/NotificationCenter.html#NotificationCenter>) → opens the schedule.

**FLW-FC-03 Mobile app (R1 step 7)** (REQ-MOB-006, REQ-NTF-002).

1. [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) → Field Coordinator menu → [`DispatcherMobileFleet`](<../../Design Artifact/mobile/DispatcherMobileFleet.html#DispatcherMobileFleet>) (availability).
2. Schedule → [`DispatcherMobileSchedule`](<../../Design Artifact/mobile/DispatcherMobileSchedule.html#DispatcherMobileSchedule>) (week list per day, read only).
3. Alerts → [`DispatcherMobileAlerts`](<../../Design Artifact/mobile/DispatcherMobileAlerts.html#DispatcherMobileAlerts>); each alert also arrives as a push notification.

**FLW-FC-04 Send a Report Breakdown and follow it** (REQ-BRK-001, REQ-BRK-005, RL-6).

1. [DashboardDispatcher](<../../Design Artifact/dashboard/DashboardDispatcher.html#DashboardDispatcher>) → "Report breakdown" → [ReportBreakdownForm](<../../Design Artifact/spk/ReportBreakdownForm.html#ReportBreakdownForm>), or [MobileReportBreakdown](<../../Design Artifact/mobile/MobileReportBreakdown.html#MobileReportBreakdown>) on the phone: pick the vehicle, write the finding note, add photos, choose the urgency → Send.
2. An Urgent report also drafts an SPK with one Mobilisasi step for the Planner, without the pop-up (REQ-BRK-003).
3. Report Breakdown → [BreakdownReports](<../../Design Artifact/spk/BreakdownReports.html#BreakdownReports>), or [MobileReports](<../../Design Artifact/mobile/MobileReports.html#MobileReports>) on the phone: every report and its status, read only. The Field Coordinator cannot create an SPK, submit it or approve it.

**FLW-FC-05 Buy parts for an SPK** (REQ-PUR-001 to 008).

1. Purchase alert → [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) (web) or Purchases → [`FCMobilePurchase`](<../../Design Artifact/mobile/FCMobilePurchase.html#FCMobilePurchase>) (phone), with the suggested items.
2. Start → pick the vendor, type receipt number and date, type the quantity bought and unit price of each listed part and take the receipt photo; the total is calculated as you type. No part can be added to the list (DEC-63).
3. Submit step; the successor(s) open per the step's `Next step opens` setting (`On_Submit` default or `After_Verified`), its Split mode and the successors' Join modes (BR-05, REQ-ENG-022); a branch not taken is not required work (REQ-ENG-024).

## 6.8a System Admin field menu (mobile, R1 step 7)

**FLW-SA-07 Field work on the phone** (REQ-MOB-008, REQ-MBL-005).

1. [`MobileLogin`](<../../Design Artifact/mobile/MobileLogin.html#MobileLogin>) → System Admin field menu → [`SAMobileHome`](<../../Design Artifact/mobile/SAMobileHome.html#SAMobileHome>): reports, purchases and open steps.
2. Report Breakdown and Purchases work as FLW-FC-04 and FLW-FC-05.
3. Steps → [`MechanicMobileStep`](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>) → Start. A Mobilisasi step shows the route to the driver's captured location, records the location trail while In\_Progress and submits on arrival or with Finish stooring; its stooring area and fee come from the destination (REQ-MBL-002 to 006). A Mechanic Action step takes services and photos and has no stooring area (DEC-90) → Submit. Either is marked Self-verified if the System Admin later verifies it.

## 6.8b Accounting (web)

**FLW-ACC-01 Issue the daily invoices** (REQ-BIL-002 to 005, REQ-BIL-007).

1. [`WebLogin`](<../../Design Artifact/shell/WebLogin.html#WebLogin>) → [`DashboardAccounting`](<../../Design Artifact/dashboard/DashboardAccounting.html#DashboardAccounting>): drafts waiting, overdue, not billable.
2. Invoices → [`InvoiceList`](<../../Design Artifact/billing/InvoiceList.html#InvoiceList>) (Draft tab): one draft per vehicle per day.
3. Open → [`InvoiceDetail`](<../../Design Artifact/billing/InvoiceDetail.html#InvoiceDetail>): check the part and service lines, add an adjustment if needed → Issue → Print → [`InvoiceDocument`](<../../Design Artifact/billing/InvoiceDocument.html#InvoiceDocument>) (black and white).

**FLW-ACC-02 Record a payment or void** (REQ-BIL-006).

1. [`InvoiceList`](<../../Design Artifact/billing/InvoiceList.html#InvoiceList>) (Issued tab) → [`InvoiceDetail`](<../../Design Artifact/billing/InvoiceDetail.html#InvoiceDetail>) → Record payment → [`InvoicePayment`](<../../Design Artifact/billing/InvoicePayment.html#InvoicePayment>) → Save; the invoice is Paid.
2. A wrong invoice: Void → [`InvoiceVoid`](<../../Design Artifact/billing/InvoiceVoid.html#InvoiceVoid>) with a reason; its SPKs move to a new Draft.

**FLW-ACC-03 Maintain customers** (REQ-BIL-001, REQ-BIL-009).

1. Customers → [`Customers`](<../../Design Artifact/billing/Customers.html#Customers>) → "+ Add customer" or open one → [`CustomerForm`](<../../Design Artifact/billing/CustomerForm.html#CustomerForm>) → Save.
2. [`InvoiceList`](<../../Design Artifact/billing/InvoiceList.html#InvoiceList>) (Not billable tab): SPKs of vehicles without a customer; set the customer on the vehicle and the SPKs move to a Draft.

## 6.8c Planner approval switch and early failure

**FLW-AM-06 Let Planners approve for a while** (REQ-IAM-008, RL-7).

1. Access Manager → [`AMRolesPermissions`](<../../Design Artifact/access/AMRolesPermissions.html#AMRolesPermissions>) → Planner approval → On, with a reason and an end time → Save; Supervisors and GMs are notified.
2. Planners now see Approvals and decide SPKs they did not create (FLW-APR-01). At the end time the switch turns off by itself.

**FLW-APR-08 Early failure on a review** (REQ-APR-011, REQ-BSL-009).

1. [`ApprovalReview`](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>) (or [`SupervisorMobileReview`](<../../Design Artifact/mobile/SupervisorMobileReview.html#SupervisorMobileReview>)): the Part age card flags Early failure with life used against normal life.
2. The Approver decides as usual; the SPK is never blocked. The event appears on the GM dashboard ([`Dashboard`](<../../Design Artifact/dashboard/Dashboard.html#Dashboard>)) and the Planner reviews the normal life in [`SettingsPartItemTypes`](<../../Design Artifact/settings/SettingsPartItemTypes.html#SettingsPartItemTypes>).

## 6.8d Setup, master data and assignment

**FLW-SA-08 Set up and go live** (REQ-IAM-010, REQ-INV-013).

1. First sign-in of the System Admin → [`SetupGoLive`](<../../Design Artifact/setup/SetupGoLive.html#SetupGoLive>) (Setup mode): checklist of what is in the system.
2. Enter master data in [`Settings`](<../../Design Artifact/settings/Settings.html#Settings>) — including the Warehouse targets and the main warehouse (FLW-SA-11) — vehicles in [`AddVehicle`](<../../Design Artifact/fleet/AddVehicle.html#AddVehicle>), documents, tyres in [`ReceiveTyres`](<../../Design Artifact/inventory/ReceiveTyres.html#ReceiveTyres>) (source Existing, into the warehouse chosen on the receipt), [`PartsBaseline`](<../../Design Artifact/fleet/PartsBaseline.html#PartsBaseline>) and [`OpeningBalance`](<../../Design Artifact/inventory/OpeningBalance.html#OpeningBalance>) for each warehouse chosen on the sheet; nothing needs approval. An opening balance sets only the chosen warehouse's stock, average cost and rack and writes its OB cards.
3. Back on [`SetupGoLive`](<../../Design Artifact/setup/SetupGoLive.html#SetupGoLive>): Go live → [`GoLiveConfirm`](<../../Design Artifact/setup/GoLiveConfirm.html#GoLiveConfirm>): reason, type GO LIVE → Go live. Every role can now sign in and every approval applies. The Go live sweep raises one Low Stock notice for every active warehouse/SKU at or below that warehouse's reorder point (above 0) to the Warehouse Managers assigned to that warehouse; a warehouse with no assigned Warehouse Manager gets no notice, and the low-stock view still lists it (REQ-INV-009, REQ-INV-019, §5.46).
4. When setup work is needed again (DEC-132): Setup and go live → Back to Setup → [`BackToSetupConfirm`](<../../Design Artifact/setup/BackToSetupConfirm.html#BackToSetupConfirm>): reason, type BACK TO SETUP → Back to Setup. Every other role is signed out until the next Go live.

**FLW-SA-09 Maintain vendors** (REQ-INV-014).

1. [`Settings`](<../../Design Artifact/settings/Settings.html#Settings>) → Vendors → [`SettingsVendors`](<../../Design Artifact/settings/SettingsVendors.html#SettingsVendors>) → "+ Add vendor" or select one → Save. The vendor appears in Goods Receipts, Part Purchase steps, external services and retread dispatches.

**FLW-SA-10 Set a vehicle's driver** (REQ-VEH-010).

1. System Admin or Field Coordinator: [`VehicleOverview`](<../../Design Artifact/fleet/VehicleOverview.html#VehicleOverview>) → Driver → Change → pick the driver → Save. Both drivers are notified and the driver app shows the new vehicle.

**FLW-PLN-09 Assign a step** (REQ-ENG-011).

1. [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) → a step card → Assign (or Reassign with a reason) → pick a user of the step's executor role. The assignee is notified.
2. Without an assignment, the first executor who acts on the step (Start, or its first action) claims it; opening it claims nothing (DEC-156); others see it read only. The assignee can Release it with a reason while it is Open or paused; the Planners are notified and the draft stays with the step.

**FLW-WHM-10 Receive parts of a cancelled SPK** (REQ-SPK-008, REQ-INV-004, REQ-INV-018).

1. Notification → [`GoodsReceiptForm`](<../../Design Artifact/inventory/GoodsReceiptForm.html#GoodsReceiptForm>) with type From cancelled SPK, prefilled with the Part Purchase items and prices; choose the receiving warehouse (required; an active Warehouse target assigned to the actor), map each line to a SKU or mark it not kept → Post receipt. Only that warehouse's stock, moving average and stock card change.

**FLW-WHM-11 Dispatch and receive a Stock Transfer** (REQ-INV-015, REQ-INV-016, REQ-INV-022 to REQ-INV-026, DEC-187, AC-INV-022 to AC-INV-027).

1. The source Warehouse Manager assigned to the source warehouse gets the single notification `Stock transfer ST-… is ready to dispatch` (only the source warehouse's assigned managers; the engine's generic step-opened notice is suppressed for a Stock Transfer, I6, so a manager assigned only to the destination or another warehouse gets none) or opens Inventory → [`StockTransfers`](<../../Design Artifact/inventory/StockTransfer.html#StockTransfers>), which lists only transfers whose source or destination is a warehouse assigned to them. Open the transfer → [`StockTransfer`](<../../Design Artifact/steps/StockTransfer.html#StockTransfer>): the header shows the source warehouse (the SPK target, read-only) and the destination warehouse, the frozen lines, and `Dispatch transfer` only for a manager assigned to the source warehouse or the System Admin.
2. `Dispatch transfer` → in one transaction one `Transfer_Out` card per part line is written at the source warehouse's moving average cost (saved as `source_cost`), only the source warehouse's `warehouse_parts.stock_qty` and the named source lots go down, named tyres get `Transferred_Out` and count as In Stock in no warehouse, no status card, tyre count or picker (the tyre branch is delivered in phase 5 by TASK-507; a tyre already In Transit on another transfer refuses the dispatch `TRANSFER_TYRE_INVALID` and the first dispatch wins — the other Sent transfer stays `Sent` and may be Cancelled, R50), the dispatch leaves the source warehouse/SKU low only when its own reorder point says so (one Low Stock notice to the source warehouse's managers), the transfer becomes `In Transit` with dispatched by/at, the step moves to In Progress, the SPK follows T7, the dispatch is audited (`stock_transfer.dispatch`) and the destination warehouse's managers get `Stock transfer ST-… is on the way`. The same request repeated with the same Idempotency-Key changes nothing more. A line above the source on-hand is refused with `TRANSFER_STOCK_SHORT` naming the source warehouse and available quantity; the transfer stays `Sent` and no card is written.
3. The destination Warehouse Manager opens the step: the In Transit tracker shows dispatched by/at and the dispatched quantity, received 0 and the derived In Transit quantity per line and in total; the receive panel shows every line's full dispatched quantity (not editable) and `Receive transfer`. A manager not assigned to the destination warehouse sees no Receive button and is refused `WAREHOUSE_NOT_ASSIGNED` (403) if they try; the same person may dispatch and receive only when assigned to both warehouses.
4. `Receive transfer` → in one transaction one `Transfer_In` card per part line is written in the destination warehouse at the carried `source_cost`, only the destination warehouse's `warehouse_parts` and moving average are recalculated ((old qty × old avg + received qty × source_cost) / (old qty + received qty), rounded half up to 4 decimals; the source cost alone for an empty destination), a destination lot is created for each `stock_transfer_item_lots` row of a line (one per source lot received; same vendor and received date, at the carried cost), each line's `received_qty` is written once, named tyres get `Transferred_In` and `tyres.warehouse_id` becomes the destination (TASK-507, phase 5), the transfer becomes `Received` with received by/at, the receipt is audited (`stock_transfer.receive`), and the step is submitted as the receiver. In Transit is now 0. A missing line or any other quantity is refused with `TRANSFER_PARTIAL_RECEIPT` and nothing is written; the same request repeated with the same Idempotency-Key changes nothing more.
5. No transfer approval exists: the Planner (or System Admin) verifies the submitted step on [`StockTransfer`](<../../Design Artifact/steps/StockTransfer.html#StockTransfer>) or [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) → Verify closes the transfer (`Closed`); Return reopens the step as Returned with the transfer still `Received`, and the destination manager resubmits with no new stock movement. The Approver approves the SPK completion in [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) (T13), where the received transfer is shown as step evidence; there is no Approve transfer button, and the Approvals Warehouse tab lists standalone stock opnames and tyre counts only.

## 6.8e Step time, troubleshooting, mobilisation and OFF units

**FLW-MEC-10 Send a Report Breakdown on the web** (REQ-BRK-001, DEC-109).

1. [DashboardMechanic](<../../Design Artifact/dashboard/DashboardMechanic.html#DashboardMechanic>) → "Report breakdown" → [ReportBreakdownForm](<../../Design Artifact/spk/ReportBreakdownForm.html#ReportBreakdownForm>), the same report screen the Field Coordinator uses: pick the vehicle, write the finding note, add photos, choose the urgency → Send.
2. The report waits for the Planner (FLW-PLN-11); an Urgent one also drafts an SPK with one Mobilisasi step, without the pop-up. The Mechanic cannot create, submit or approve an SPK.

**FLW-MEC-07 Start, pause and resume a step** (REQ-ENG-012 to REQ-ENG-016, DEC-87).

1. Open a step that tracks work time: the form is read only and the waiting time runs from the moment the step opened; opening, viewing or Save draft never starts it.
2. Start, or "I started earlier" for a forgotten Start: up to 2 hours back and never before the step opened, with a reason; the start is marked entered.
3. Pause with a reason (Waiting for parts, Waiting for the vehicle, Waiting for vendor or agency, Break or shift ended, Other): work time stops, the form is read only and Submit is unavailable. Resume unlocks it at once. A change request pauses the step by itself with reason Change request and resumes it when the request is decided (FLW-MEC-05).
4. Submit. A wrong time is corrected only by the System Admin on [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) (Correct time, with a reason and an audit record). A module that does not track work time, such as Part Replacement, skips this flow (DEC-95).

**FLW-MEC-08 Do a Part Check step** (REQ-CHK-001, REQ-CHK-002, REQ-CHK-005, REQ-CHK-007, DEC-88, DEC-89).

1. [`DashboardMechanic`](<../../Design Artifact/dashboard/DashboardMechanic.html#DashboardMechanic>), "My steps" → Open → Start → [`PartCheck`](<../../Design Artifact/steps/PartCheck.html#PartCheck>): one card per part the Planner listed, with what to check.
2. For each part write the condition, choose Good, Repair or Replace and add at least one photo; a Repair or Replace part may be marked Unsafe to drive. Parts not on the list may be added (Added by mechanic) under the same rules.
3. Record the check service: for an internal team at least one catalog service of category Diagnosis at its fixed price (a free check uses a Rp 0 service); for an external workshop the vendor, description, price and invoice image. Stooring for a field check comes from the SPK's Mobilisasi step (FLW-MEC-09), not from this step.
4. Submit; it is refused until every part is complete. A part marked Unsafe to drive notifies the Planner, Supervisor and Field Coordinators and shows a warning on the vehicle and the schedule; it never blocks the vehicle.

**FLW-PLN-10 Turn a Part Check into a repair SPK** (REQ-CHK-003, REQ-CHK-004, REQ-CHK-006).

1. Verify the Part Check step in [`PartCheckVerify`](<../../Design Artifact/steps/PartCheckVerify.html#PartCheckVerify>) (as FLW-PLN-05). When at least one part is Repair or Replace, the system creates one Draft SPK with source Part\_Check for the same vehicle, priority Urgent when a part is Unsafe to drive, with its steps built from the findings; when every part is Good, no draft is made.
2. Open the draft → [`CreateSPKFromCheck`](<../../Design Artifact/spk/CreateSPKFromCheck.html#CreateSPKFromCheck>): the findings and their photos are carried over; change the steps as in any SPK.
3. Activate: submit for approval; the SPK becomes Active only after an Approver approves it (FLW-APR-01), and the activating user counts as its creator for BR-03. Or Discard draft with a reason; the draft keeps its link to the check and is never made again for that step.
4. The check SPK completes and is billed on its own; [`SPKDocumentCheck`](<../../Design Artifact/spk/SPKDocumentCheck.html#SPKDocumentCheck>) prints the Part Check section with the follow-up SPK number for reference.

**FLW-PLN-11 Create an SPK from a Report Breakdown** (REQ-BRK-004 to REQ-BRK-007, REQ-SPK-017, DEC-91, DEC-109).

1. Urgent from a Driver: [UrgentReportPopup](<../../Design Artifact/shell/UrgentReportPopup.html#UrgentReportPopup>) covers any web page and closes only with Create SPK. The first Planner to press it closes it for all Planners, and the draft opens in [CreateSPKFromReport](<../../Design Artifact/spk/CreateSPKFromReport.html#CreateSPKFromReport>) in a new tab. Any other report: Report Breakdown → [BreakdownReports](<../../Design Artifact/spk/BreakdownReports.html#BreakdownReports>) (Urgent and High first) → open one → Create SPK.
2. [CreateSPKFromReport](<../../Design Artifact/spk/CreateSPKFromReport.html#CreateSPKFromReport>): the vehicle, source and priority are filled; the note, photos and location show read only; the description shows "Report reference: RB-yymmddNNNN" as the source of the SPK. Compose the steps as in FLW-PLN-01; Mobilisasi is in the palette with its destination filled.
3. Save draft, or Submit for approval; the report becomes Converted when the SPK is first saved. The Approver sees the reference and the report photos (FLW-APR-01), and the completion cycle begins.
4. Or Reject → [RejectReport](<../../Design Artifact/spk/RejectReport.html#RejectReport>): a reason is required, the reporter is notified, a linked Draft SPK is Cancelled and its number is not reused; the report stays in the vehicle history.

**FLW-MEC-11 Inspect a vehicle on the phone** (REQ-BRK-008, REQ-BRK-009).

1. Mechanic menu → Inspection → [MobileInspection](<../../Design Artifact/mobile/MobileInspection.html#MobileInspection>): pick the vehicle, Pass or Fail per item, odometer of a Powered vehicle (saved with source Mechanic). A Fail needs a photo, a description and an urgency → Submit.
2. A Fail raises a Report Breakdown for the Planner (FLW-PLN-11); it never drafts an SPK and never shows the pop-up.

**FLW-MEC-09 Mobilisasi to a broken-down vehicle** (REQ-MBL-001 to REQ-MBL-006, REQ-BRK-003, DEC-90, DEC-109).

1. An Urgent report (FLW-DRV-02, FLW-SA-04, FLW-FC-04, FLW-MEC-10) drafts an SPK with one Mobilisasi step at the captured location. For any other report the Planner adds Mobilisasi from the module palette of [CreateSPKFromReport](<../../Design Artifact/spk/CreateSPKFromReport.html#CreateSPKFromReport>), and its destination is filled from the report and can be changed. The Planner adds the other steps and submits it (FLW-PLN-11, FLW-APR-01).
2. When the step opens, the executor opens it on the phone ([`MobilisasiMobile`](<../../Design Artifact/mobile/MobilisasiMobile.html#MobilisasiMobile>), or [`MechanicMobileStep`](<../../Design Artifact/mobile/MechanicMobileStep.html#MechanicMobileStep>) from the System Admin field menu, FLW-SA-07) and presses Start: the map shows the route to the destination, and the location trail is recorded while the step is In\_Progress and online.
3. Reaching the destination submits the step by itself; Finish stooring submits it before arrival. Recording stops at submit.
4. The stooring fee of the destination's area is charged as a snapshot: once per SPK per area per day, Rp 0 for the workshop. The Planner or System Admin sees the trail and the stooring duration in [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) and the SPK detail; every view is written to the access log. The trail never appears on the SPK document or the invoice.

**FLW-APR-09 Follow an SPK that overruns its planned day** (REQ-SCH-003, REQ-SCH-007, REQ-BIL-003, SM-VEH, DEC-92).

1. The daily job at 00:30 WIB finds a scheduled SPK not Completed after its planned day: the card is marked Missed, flagged rolled-over / late and moved to the next day (FLW-PLN-04). The SPK creator, the executor of its open step, the Planners, the Field Coordinators and the GM get a late alert, again every morning until the SPK is Completed, Cancelled or moved.
2. If that SPK's first step had already started (the vehicle was in Repair), the vehicle becomes OFF and the SPK's OFF days rise by one per WIB day, counted once even when the job runs twice. OFF never blocks or changes the SPK (BR-13) and does not block SPK creation or amendment.
3. When the SPK is Completed or Cancelled the vehicle leaves OFF. The invoice draft of a completed SPK carries an Off\_Unit line, OFF days × the OFF-unit daily rate from Settings, at cost without markup (FLW-ACC-01).

## 6.8f Workflow graph: compose, revise, decide and execute (DEC-183, DEC-184)

**FLW-PLN-12 Compose a DAG workflow in the Flow and List views** (REQ-SPK-017, REQ-SPK-018, REQ-SPK-019, REQ-SPK-020, REQ-SPK-021, REQ-SPK-022, REQ-SPK-023, REQ-ENG-018, REQ-ENG-025).

1. [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) opens in the Flow view with the Steps palette and `Add gateway` at the top right and the Flow / List toggle in the toolbar. The toolbar also carries Undo, Redo and Auto-layout.
2. Drag a module card from the palette into the canvas: it morphs into the full step card with the module's general settings defaults filled. Drop on empty canvas → a new start step (a second one is another start step, numbered `1a`, `1b`, …); drop on the arrow A → B → the step is inserted between A and B. Drop outside the canvas or press Esc → nothing changes.
3. Hover, keyboard-focus or tap a simple card to open its detail overlay with no node or edge moved and no layout shift: set Title (default the module name), Executor role(s), Assignee (empty shows `Unassigned — the first executor who acts claims`), Verified by, Optional, Instructions and `Next step opens` (`On_Submit` default or `After_Verified`; hidden on a sink step, whose stored default is ignored). Fill the module-specific section; the overlay closes on pointer/focus leave, Esc or an outside tap and stays open while a field is focused. For a Stock step that section requires the source warehouse — one active Warehouse target (`step_config.source_warehouse_id`) — and the plan cannot be saved or submitted while it is empty; the source is stored on the step and applies to every target kind (REQ-STK-003, REQ-INV-016, DEC-186).
4. Connect steps by dragging a port and rewire by dragging an arrow end; drag a card's header or grip to move it in the layout only; a self-edge, duplicate edge or cycle is refused with a message and nothing changes. Undo, Redo and Auto-layout work from the toolbar; every drag action also has `Add after`, `Connect to…`, `Move…` and `Remove` for keyboard and touch.
5. Where a node has two or more incoming or outgoing edges its detail overlay shows the Join and Split mode selectors, default `AND`. Choose `XOR` or `OR` as Split mode where branches are conditional and edit the conditions, the decider role (default Planner or System Admin; role rules may restrict) and the optional default branch in the structured editor. `Add gateway` opens [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>) to add an `AND`, `XOR` or `OR` split or join. `Save gateway` validates only the gateway's node-local fields and adds a new gateway as an unconnected draft node (no edge yet, never evaluated); the Planner connects it (one input and two or more branches for a split; two or more inputs and one output for a join) before saving the plan, and the composer shows the missing-connection error and refuses plan save/submit until every gateway is valid. An `AND` split has no conditions, decider or default branch; an `AND` join fed by a possibly inactive branch is refused at plan save. The editor has no script or free-form code input.
6. Toggle to [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>): the same plan grouped by readiness level (`START STEPS` first), with `Opens when (all)`, `Feeds into`, `Next step opens` and the junction mode badges. Edit a dependency from a chip's `＋`, drag a row within its group for the display order only, or drop a module card on the Start group to add a start step. Filter and Group by are display only. Edits in either view appear at once in the other without saving.
7. Save draft or Submit for approval: the graph is validated (`validateDag`, `validateCondition`), including missing connections and `GATEWAY_ARITY` for every gateway; an invalid graph (for example an unconnected new gateway) is not saved and the message names the node or edge. The SPK then goes to the Approvers (FLW-APR-01). Applying a preset builds the stored-order linear chain (`AND` modes, `On_Submit`, default general settings); Save as preset is offered only for a linear chain without gateways or branches (REQ-REG-003, ruling R25).

**FLW-PLN-13 Revise the workflow graph in a change request — owned by TASK-611 (controller ruling R29)** (REQ-CR-003, REQ-CR-008, REQ-SPK-018, REQ-SPK-023, REQ-ENG-020).

> In R1 the DAG composer applies to `CreateSPK` only. `CreateSPKRevision` keeps the existing ordered-step composer until TASK-611 adopts the DAG composer for amendments; TASK-611 depends directly on TASK-319 and this flow is its E2E flow, not TASK-319's.

1. From FLW-MEC-05, open [`CreateSPKRevision`](<../../Design Artifact/spk/CreateSPKRevision.html#CreateSPKRevision>): in R1 the existing ordered-step composer; after TASK-611 adopts the DAG composer, the same Flow / List composer (FLW-PLN-12).
2. Once `CreateSPKRevision` uses the DAG composer, the revision may add, remove or rewire edges, change Join/Split modes and add or remove gateway nodes only under the existing plan-edit rules: content of a step already submitted or verified cannot change, and a recorded junction decision is final and is not re-opened, re-evaluated or reversed (`REQ-CR-003`, `REQ-CR-008`, `REQ-ENG-021`).
3. A condition can be changed only while its split is not yet decided and the plan is editable. An `AND` split still takes no condition, decider or default branch, and an `AND` join still cannot receive a possibly inactive branch. Save draft or Send revision runs the validation; an invalid graph is refused with the message at the field or branch.
4. Send revision for approval → [`AmendmentReview`](<../../Design Artifact/approvals/AmendmentReview.html#AmendmentReview>) (FLW-APR-02). An approved revision applies the graph change, raises the amendment number and records the plan version; a start step added while the SPK is In Progress opens immediately and notifies its executor (`REQ-ENG-023`).

**FLW-PLN-14 Verify a step and decide a held XOR/OR split** (REQ-ENG-021, REQ-ENG-022, REQ-ENG-024, REQ-SPK-022, REQ-SPK-023, AC-SPK-018, AC-SPK-019).

1. [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>) "To verify" or the notification → [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) (FLW-PLN-05). Verify or Return with a required note as in FLW-PLN-05; a Return does not re-lock successors that already opened (`REQ-ENG-022`).
2. When an `XOR`/`OR` split at a gateway or at a step's outgoing edges cannot be decided by its conditions, it is held: a gateway shows `Needs_Decision` (or the step-node decision is open) and no branch opens. On the held split's read-only detail — the after-run gateway/step detail in the composer, and [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>)/[`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) — the configured decider (default Planner or System Admin; role rules may restrict; existing `spk.*` capabilities only, the decision itself using `spk.create`) sees `Decide…`. A `spk.view`-only user or another role neither sees it nor can decide, and the server re-checks role, capability and the live held state on Confirm. The action is never offered on a decided or superseded split.
3. `Decide…` opens the decision form (the decision variants of [`GatewayCondition`](<../../Design Artifact/spk/GatewayCondition.html#GatewayCondition>)): it shows the split kind (`XOR` or `OR`), the branches with their condition results and read-only snapshot context, the marked default branch pre-selected only (radio buttons for `XOR`, checkboxes for `OR`; nothing else selected), the exact arity — “Choose exactly one branch for an XOR split.” or “Choose at least one branch for an OR split.” — and Confirm and Cancel. The form is keyboard and touch operable (labelled groups, Tab/Shift+Tab and arrow keys/Space, Esc cancels and returns focus to `Decide…`, targets at least 44 × 44 px); a pre-selected default never activates anything by itself. Cancel changes nothing. Confirm calls `decideSplit`; the choice is final and records source `Manual`, or `Default` when the chosen set includes the pre-marked default, the decider, the time, the active branches and the condition snapshot. An `AND` split has no decider.
4. IF Confirm is pressed on a split that was already decided or superseded (another decider won, or an approved revision superseded the open evaluation), THEN the server refuses with 409 and the form shows exactly “already decided or superseded — reload” and changes nothing; reloading shows the new live state.
5. [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>), the timeline, [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>) and the audit show the gateway statuses and the junction decisions: each timeline/audit event names the actor (decider or `System`), time (WIB), source `Auto`/`Manual`/`Default` and branch outcome (active, not-taken); the SPK document's Workflow decisions section after the steps lists node/gateway title, junction kind (`AND`/`XOR`/`OR`, split/join), status, active branches, not-taken branches, decider, decided at (WIB) and source; an inactive branch is never shown as required work and no extra PII is shown. "Request completion approval" is enabled only when every active assignment step is Verified or Skipped, every active gateway is `Done` and every `XOR`/`OR` split at a step node is decided; inactive branches are excluded (FLW-PLN-07, `REQ-ENG-024`).
6. In Flow and List the cards, edges and rows show the active and not-taken branches, the decision source `Auto`, `Manual` or `Default`, the decider and time for a manual decision; each gateway shows its status, read-only (a reached split gateway is `Done` or `Needs_Decision`, never `Pending`; a join gateway waiting for another active incoming branch shows `Pending`); a recorded decision cannot be re-opened or reversed from the composer (`REQ-SPK-022`).

**FLW-MEC-12 Work through a DAG with gateways** (REQ-ENG-019, REQ-ENG-022, REQ-ENG-023, REQ-ENG-024, REQ-SPK-019).

1. The SPK is approved: every start step opens (`1a`, `1b`, …, `REQ-ENG-023`) and its executor is notified; the other steps and gateways stay Locked. The executor's step card shows its Title, badges (`START`, `VERIFY FIRST`, `OPTIONAL`, `SHARED`, and its `JOIN`/`SPLIT` mode badge when applicable) and `Next step opens`.
2. Open the step, Start and Submit as usual (FLW-MEC-01, FLW-MEC-07, FLW-WHM-01). On submit the step's `Next step opens` setting applies to all its outgoing edges: `On_Submit` (default) lets a successor open while verification runs in parallel; `After_Verified` keeps its successors Locked until the step is Verified or Skipped.
3. When the step's outgoing gate is met, its Split mode decides the branches: `AND` activates every outgoing branch; `XOR`/`OR` activate only the branches selected by the condition snapshot or by the decider's decision (FLW-PLN-14) and mark the rest not taken. A branch not taken is never required work. A Skipped step satisfies either unlock mode and any join.
4. A successor opens only when every predecessor's unlock rule for it is met and its own Join mode is ready (`AND` default; `OR` waits for every active incoming branch; `XOR` waits for one active incoming branch, while any other active incoming branch remains required work). A gateway between steps is passed when its incoming requirements are met; a held `XOR`/`OR` split waits for its decider and the SPK keeps its status. The timeline and each gateway's diamond in Flow (its row in List) show that gateway's status and the selected branch(es). The History tab shows each gateway/split event with actor (the decider or `System`), time (WIB), source (`Auto`/`Manual`/`Default`) and branch outcome (active, not-taken), never listing an inactive branch as required work and adding no extra PII. A join gateway waiting for another active incoming branch shows `Pending`, while a reached split gateway is already `Done` or `Needs_Decision`.
5. The SPK reaches Pending\_Verification (T11) only when every active assignment step is Submitted, Verified or Skipped, every active gateway is `Done` and every `XOR`/`OR` split at a step node is decided; completion (T13) additionally needs every active assignment step Verified or Skipped. Inactive branches are excluded from required work and count as satisfied for `OR`/`XOR` joins and completion (`REQ-ENG-024`).

## 6.8g SPK targets: non-vehicle work and the target master (DEC-185, ADR-0005)

**FLW-PLN-15 Create and run an SPK for a Warehouse, Pool or Workshop target** (REQ-SPK-024, REQ-SPK-025, REQ-SPK-026, REQ-SPK-027, REQ-SPK-028, REQ-REG-009, REQ-ENG-009, REQ-DOC-007).

1. [`SPKList`](<../../Design Artifact/spk/SPKList.html#SPKList>) → "+ Create SPK" → [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>). In the Surat Perintah Kerja card the target type selector offers exactly `Vehicle` (default), `Warehouse`, `Pool` and `Workshop` — no `Other` and no free text — and the target picker is required (exactly one target). The user holds `targets.read` through any role that can view or create an SPK.
2. Choose `Warehouse` (or `Pool` or `Workshop`): the picker now lists only active `spk_targets` rows of that kind, with code and name and search by code or name; an inactive target is not offered. Choose one. `Vehicle goes to the workshop`, odometer, vehicle downtime/status and the other vehicle-only fields disappear (`REQ-SPK-027`); the Steps palette re-filters to the modules whose `allowed_target_types` includes the chosen kind.
3. Compose the SPK as in FLW-PLN-01 or FLW-PLN-12: title, category, priority, description, the allowed modules from the palette (for example Stock, Part Purchase, Mechanic Action or DocStep; never Mobilisasi, Driver Call, Part Replacement or Part Check on this target) and their details. A condition on an `XOR`/`OR` split offers no `vehicle.*` or vehicle-history field. For a DocStep on this target, in its creation section the Planner or System Admin names one or more required documents (or one required item) and instructions for the target's evidence — not a vehicle document. A preset that contains a module not allowed for the target type is refused with the module named and nothing is applied; a preset that passes the module filter has its stored workshop flag ignored for this target — `spks.requires_downtime` stays false, and the flag is never stored as true, displayed or used as downtime (the same preset on a Vehicle-target SPK sets the workshop flag from the preset). A preset containing a Document step whose stored config does not match the target kind — the evidence `required_documents` config for a Vehicle target, or vehicle-renewal config for a Warehouse, Pool or Workshop target — is refused with `PRESET_TARGET_CONFIG_MISMATCH`, nothing applied and no step created; a matching Document-step config applies normally (REQ-REG-003, ruling R46).
4. Save draft or Submit for approval. The server re-checks that exactly one active target of the chosen kind is named, that `vehicle_id` is NULL for a non-vehicle target, and that every step's module is allowed for the target type; a refusal writes nothing and names the field or module. The SPK follows the same SM-SPK T1 to T15 lifecycle as any SPK and never changes a vehicle status or part item (T3 freezes the target).
5. The SPK list target column, the detail header and the step banner show the target type, code and name instead of a plate. The target may be changed only while the SPK is a Draft or Rejected SPK being edited; a revision after approval cannot change the target (cancel and recreate instead).
6. Execution and completion: allowed steps run as usual — for example a Stock step of a Warehouse SPK issues parts to that target and its Goods Issue carries the target with no `vehicle_id`, and a Mechanic Action records its services against the target. On completion approval (T13) the common effects run but no vehicle status, part item or tyre changes. The SPK document prints the target type, code and name, omits plate, odometer and every vehicle-only field, and shows only the SPK's own slice/allocation. No invoice is generated for a Warehouse, Pool or Workshop SPK in R1 (invoicing remains Vehicle-only, controller ruling R36). A report filtered by vehicle excludes this SPK; a target filter includes it. A DocStep on this target is a target evidence upload: the executor uploads one file per required target-document item through the existing SPK attachment/file store and may add a note; Submit is refused, with the message at the item, until every required item has a file (an Optional DocStep may be skipped with a reason under REQ-ENG-009); the Planner or System Admin verifies the uploaded files. No vehicle document, `vehicle_documents` or `document_types` row, expiry, renewal, warning day, alert or SM-DOC transition is used, and no vehicle document or Blocked status changes.
7. Refusals along the way: an inactive target named for a new SPK → `TARGET_INACTIVE`; both a vehicle and a target, or neither → `TARGET_COMBINATION_INVALID`; a target row whose kind differs from `target_type` → `TARGET_KIND_MISMATCH`; a step with a module not allowed for the target type → `MODULE_TARGET_NOT_ALLOWED` naming the module and kind; nothing is written.

**FLW-PLN-16 Plan and verify a Stock Transfer** (REQ-INV-015, REQ-INV-022, REQ-INV-025, REQ-INV-026, DEC-187, AC-INV-021, AC-INV-025, AC-INV-027).

1. [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>): choose target type `Warehouse` and the source warehouse as the SPK target (for example WH-A); the Steps palette offers `Stock Transfer` for a Warehouse-target SPK only. Add the step and open its detail: choose the destination warehouse (an active Warehouse target other than WH-A; WH-A itself is refused with `TRANSFER_SAME_WAREHOUSE`), then add lines — parts with a quantity and, optionally, a source lot, or tyres In Stock in WH-A at quantity 1 that are not In Transit on an `In_Transit` Stock Transfer — with an optional note. A tyre may appear on at most one line of this transfer (the same tyre twice is refused); the same tyre may be claimed by another `Sent` transfer because a Sent claim is not a lock (R50). A line above WH-A's on-hand at save is refused; nothing is dispatched and no stock moves. The same selection can be edited while the SPK is Draft or Rejected; saving it is the SPK draft save. A Draft save that replaces the steps rebinds the same transfer (same `transfer_no` and `spk_id`) to the surviving Stock Transfer step's new assignment id, with the changed destination and replaced lines, in the same transaction (R49); removing the Stock Transfer step from the Draft SPK cancels the transfer (`Cancelled`, `assignment_id` NULL, audit `step_removed`) with no stock card. A committed Draft always has an assignment; a Sent or later transfer can no longer change.
2. Submit for approval and the Approver's creation approval (T3): the destination, lines and the SPK target (the source) are frozen, the transfer becomes `Sent` and the step is Open; only the Warehouse Managers assigned to WH-A are notified `Stock transfer <transfer_no> is ready to dispatch` (dedupe key `stock-transfer:ready:<transfer id>:<user id>`; the engine's generic step-opened notice is suppressed for this step, so a manager assigned only to the destination or another warehouse is not notified — I6). The Planner does not dispatch.
3. After the source Warehouse Manager dispatches and the In Transit tracker shows the transfer, the Planner does not act; the destination Warehouse Manager receives every line in full, which submits the step. The Planner's "To verify" list and the submitted-step notification now show the Stock Transfer: open [`StockTransfer`](<../../Design Artifact/steps/StockTransfer.html#StockTransfer>) or [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) to read the transfer number, source and destination warehouses, lines and quantities, dispatch and receipt stamps and the two warehouse effects — no transfer approval button exists. `Verify` marks the step Verified and closes the transfer (`Closed`); `Return` with a note sends the record back to the destination Warehouse Manager, who resubmits without a new stock movement.
4. Once every active step is Verified or Skipped (BR-05), request completion (FLW-PLN-07). The Approver decides the SPK completion in [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) (T13), where the received transfer is shown as step evidence; the Stock Transfer has no approval of its own. A successor step with `Next step opens` = `On_Submit` opens when the receipt submits the transfer, one with `After_Verified` only when the Planner verifies.
5. Cancelling a Warehouse-target SPK that has a Stock Transfer: before dispatch (transfer Draft or Sent) the transfer becomes `Cancelled` with `stock_transfer.cancel` (its non-null `assignment_id` stays; removing the Stock Transfer step from a Draft SPK instead cancels it with `assignment_id` NULL and reason `step_removed`, R49); while the transfer is In Transit the cancel is refused with `TRANSFER_IN_TRANSIT` until the destination has received it; after receipt the transfer closes without reversing the receipt. No stock leaves a warehouse without an open `Stock_Transfer` step of an active SPK (BR-01).

**FLW-SA-11 Maintain the target master (Warehouse, Pool, Workshop)** (REQ-SPK-025, REQ-SPK-024, REQ-SPK-027, REQ-INV-015; followed by a Planner as well as the System Admin, since both hold `targets.manage` in the default matrix).

1. Sidebar Settings → [`SettingsTargets`](<../../Design Artifact/settings/SettingsTargets.html#SettingsTargets>) (the Settings item shows for `targets.manage` or `targets.read`; the write controls only for `targets.manage`). The table lists the Warehouse, Pool and Workshop targets with kind, code, name, address, geopoint, PIC, active state and, for an external Workshop (a Workshop with a vendor link), its vendor, with search and kind/active filters. No create, edit or deactivate control is shown to a holder of `targets.read` only, and the server refuses every write from a non-holder (403).
2. "New target" opens the target form: kind `Warehouse`, `Pool` or `Workshop` only — a Vehicle is added in Vehicles, never here —, Code, Name, Address, Geopoint (lat and lng), PIC (optional active user), Active (on by default) and an optional Vendor link offered only for a Workshop (linking a vendor makes the Workshop external; leaving it empty makes it internal). For a Workshop the form also shows `Geofence radius (m)` (default `100`, whole number 50 to 1000, `50–1000 m. Used for Driver Call arrival.`; `REQ-DCL-002`); Warehouse and Pool forms have no radius field. Code and Name are required for every kind; Address and a valid Geopoint are required for a Workshop, and its geofence radius must be 50 to 1000 m; lat and lng are both set or both empty for the other kinds; a Vendor link is accepted only for a Workshop, never for a Warehouse or Pool.
3. "Save target" checks the fields and the unique code (a duplicate is refused with the reason at the Code field), saves the target and writes one audit record with before and after. "Edit target" changes the same fields and writes one audit record; an internal Workshop has no vendor link; an external Workshop is a Workshop with a vendor link. An invalid geofence radius (`49`, `1001`, a decimal or blank) is refused at the field and nothing is saved; the Workshop's row shows its radius (e.g. `100 m`).
4. "Deactivate" on an active target with no blocker opens the ordinary confirmation `SettingsTargetsDeactivate` (Plan B state preserved), which lists every open SPK naming it — any status other than Completed or Cancelled — by number and explains that new SPKs can no longer choose it while existing SPKs keep resolving it. Confirm: the target becomes Inactive, stays in the table and in every existing SPK's label and history, and one audit record is written. "Activate" makes an inactive target selectable for new SPKs again, with one audit record. Targets are never deleted.
5. A user without `targets.manage`, for example a Mechanic, Warehouse Manager, Supervisor, GM or Field Coordinator, sees the page read-only at most and is refused every write; the Access Manager, Driver and Accounting have neither `targets.read` nor `targets.manage`. Capabilities come from the effective set and `allowedActions`, never the role name.
6. **Main warehouse and warehouse assignments (DEC-186, REQ-INV-015).** On the same page a Warehouse row shows a `Main warehouse` badge when it is the id in `app_settings.inventory_main_warehouse_id`. The System Admin alone — not a Planner holding only `targets.manage` — sees `Set as main warehouse` on another active Warehouse row; choosing it writes the setting with one audit record and moves no stock. In the right panel of the selected Warehouse row the System Admin alone ticks the active Warehouse Manager accounts assigned to that warehouse (`warehouse_users`); each tick or untick saves immediately with one audit record. The checklist is never offered for a Pool or Workshop row or an inactive warehouse.
7. Deactivating a Warehouse target with a blocker: the separate blocked dialog `SettingsTargetsDeactivateBlocked` states that it cannot be deactivated with `WAREHOUSE_DEACTIVATE_BLOCKED` (409) and names each blocker — the main warehouse, a non-zero stock quantity of any SKU, a Stock Transfer not Closed or Cancelled naming it as source or destination, or a Draft Goods Receipt or undecided stock opname or tyre count naming it — with no Deactivate button. An unblocked Warehouse target shows the ordinary confirmation of step 4 (open SPK list). A Warehouse target's tyre blockers count only tyres whose `warehouse_id` names it (an unowned Issued tyre blocks none, R51). Any other Warehouse target deactivates as in step 4 and is then no longer offered as a warehouse for a new receipt, Stock step source, stock opname, opening balance, tyre document, Stock Transfer or `warehouse_users` assignment; existing documents and SPKs keep resolving it. Activating it returns it to those choices.

## 6.8h Shared steps across SPKs: plan, run, revise, verify (DEC-188, DEC-189)

A shared step is one `shared_steps` header across two or more live SPKs plus one ordinary slice (`spk_assignments.shared_step_id`) in each connected SPK; R1 shares only Part Purchase, Stock, Mechanic Action and DocStep, never Optional (`REQ-ENG-026` to `REQ-ENG-030`, `specs/design.md` §5.48 and §5.49).

**FLW-PLN-17 Plan, run, revise and verify a shared step across SPKs** (REQ-ENG-026, REQ-ENG-027, REQ-ENG-028, REQ-ENG-029, REQ-ENG-030, DEC-188, AC-ENG-032 to AC-ENG-041).

1. Planner (with access to SPK A and SPK B) or System Admin opens [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) → Steps palette → `Add shared step` (offered only for the four shareable modules and only with at least two live SPKs) → [`SharedStepComposer`](<../../Design Artifact/spk/SharedStepComposer.html#SharedStepComposer>).
2. Connects SPK A and SPK B (a third live SPK may be added while the header is not Submitted and the affected slices are not Fulfilled), places each SPK's slice node and its own edges, sets the shared Title, executor roles, optional assignee, verifier role, instructions, shared config and per-SPK requirements; there is no Optional control. Saving is refused `SHARED_MIN_SPKS` with fewer than two live SPKs and `MODULE_NOT_SHAREABLE` for any other module.
3. Each connected SPK's approval (T3) opens its slice when the slice's own gate is met; the executor starts the one shared run once and a slice opening later joins it without a second Start. A slice's successor opens under that slice's `Next step opens` and no other SPK's slice is read.
4. When slice A is fulfilled it is Submitted and locked; its verifier verifies or returns it on [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>) or the SPK's verify view. SPK A completes on its own while the header stays In Progress for SPK B.
5. Unable: the executor presses `Declare unable` with the partial quantity and note; the Planner is notified; the Planner revises the requirement while editing is allowed or presses `Close and add residual step…` to create a new step (single or shared) in the affected SPK's place; other slices continue.
6. A connected SPK cannot be cancelled while the header is In Progress or Submitted (`SHARED_STEP_ACTIVE`); a whole shared step is removed only before the run starts; the header is Closed when every slice is Verified or closed through a residual. Every step is in the shared audit ([`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) Shared step panel).

**FLW-PLN-18 Compose a Draft SPK with a shared slice and follow its per-SPK gates** (REQ-ENG-026, REQ-ENG-027, REQ-ENG-028, REQ-ENG-030, DEC-188, AC-ENG-032, AC-ENG-033, AC-ENG-035, AC-ENG-039).

1. Planner opens [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) for SPK A, adds a shareable module (Stock, Part Purchase, Mechanic Action or DocStep) as a shared step through [`SharedStepComposer`](<../../Design Artifact/spk/SharedStepComposer.html#SharedStepComposer>) and connects at least SPK B; the same step is placed in each connected SPK's own plan.
2. In SPK A's Flow view and [`WorkflowComposerList`](<../../Design Artifact/spk/WorkflowComposerList.html#WorkflowComposerList>) the slice appears as an ordinary step with the `SHARED` badge and the inherited title (read-only), its own `Next step opens`, Join/Split modes and edges only to SPK A's nodes; no Optional toggle exists.
3. The Planner edits SPK A's own edges around the slice inside SPK A (a cross-SPK edge is never offered), sets `After_Verified` or `On_Submit` per slice, and submits SPK A for approval; SPK B is composed or already running independently.
4. After approval the slice opens by its own gate; its card links to [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>) where the shared run clock and the connected SPKs' per-slice progress are shown; SPK A's [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) panel links the shared events once beside SPK A's own stamps.
5. A change request or revision on SPK A may change only SPK A's own not-yet-submitted slice content; an attempt to change the shared header, shared records, the connection or SPK B's slice is refused `SHARED_EDIT_REQUIRED` and belongs to the Planner/System Admin shared edit of `REQ-ENG-028`.

**FLW-FC-06 Buy once for several SPKs and allocate what was bought** (REQ-PUR-010 to REQ-PUR-014, DEC-189, AC-PUR-009 to AC-PUR-014).

1. Field Coordinator (the shared executor; Warehouse Manager as the module allows, System Admin) opens the shared Part Purchase slice on [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) or the shared detail [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>); the header shows the Planner's requirements per part: each connected SPK's need and the Warehouse stock target.
2. Starts the one shared run and records each bought line with `Add bought line`: part, actual vendor (master or typed Other), receipt number where given, receipt date, quantity actually bought, actual unit price typed from the receipt; uploads the receipt photos once on the shared header.
3. Opens `Allocate…`: types the actual split among the connected SPKs and Warehouse stock — free within each SPK's remaining need and the stock target, not limited to the Planner's split; a Warehouse-stock allocation names the receiving warehouse; anything beyond the targets is shown as `Unallocated — Planner decides`.
4. Submits a slice when the SPK's need is covered (or partly covered and the remainder declared unable): [`PartPurchase`](<../../Design Artifact/steps/PartPurchase.html#PartPurchase>) shows the slice's own lines at the binding actual price and its own total; the buyer may submit the other slices in the same run.
5. The Warehouse Manager of the receiving warehouse posts the Draft Goods Receipt from the allocation (normal `GoodsReceiptDetail`), which raises only that warehouse's stock at its new moving average and records a stock card; the shared detail marks the requirement `Fulfilled` and shows the Goods Receipt number.
6. The Planner verifies each slice for its SPK on [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>) or [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>) (lines, binding prices, total against the receipt photos) or returns it with a note; an unfilled remainder is revised while editing is allowed or closed with `Close and add residual step…` (FLW-PLN-17).

**FLW-WHM-12 Run a shared Stock step: one source warehouse, one Goods Issue per SPK** (REQ-STK-013 to REQ-STK-016, DEC-189, AC-STK-007 to AC-STK-011).

1. Warehouse Manager assigned to the shared source warehouse (or System Admin) opens the shared Stock slice on [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>) or [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>): the source warehouse is fixed by the Planner on the shared header and read-only here; the slice shows only this SPK's parts and, on a Vehicle target, its planned tyre sizes; the in-stock figures are the source warehouse's only.
2. Starts the one shared run; records the actual quantity per line for this SPK and picks this SPK's tyres with the `Tyres for this SPK` picker (one tyre per unit, In Stock in the source warehouse, not In Transit; mandatory on a Vehicle-target slice with a tyre line); uploads the supplier invoice images once on the shared header's `Supplier invoice images`.
3. `Submit slice and post Goods Issue`: one Goods Issue for this SPK with its own number, this SPK's target, the one source warehouse, its stock card and average cost, its `spk_parts` lines, this SPK's tyres Issued to it, and the source warehouse's low-stock alert; this slice is now Submitted and its successor opens per its own `Next step opens`. If a line exceeds the source warehouse's stock the submit is refused for this slice; `Confirm shortfall for this SPK` issues what is available and adds a Part Purchase step after this slice while the other slices continue.
4. The Warehouse Manager goes on to the other connected SPK's slice (for example the next day): its own actual quantities, its own tyres, its own Goods Issue number; the header stays In Progress until every slice is submitted.
5. The Planner verifies or returns each slice for its SPK; a Return reopens only that slice and its posted Goods Issue stands (correction by `StockReversal`, REQ-STK-008); a resubmission writes no second issue.
6. Each SPK's own SPK document prints only its own slice and parts; the shared header's invoice images are on [`SharedStepDetail`](<../../Design Artifact/spk/SharedStepDetail.html#SharedStepDetail>) and the SPK detail's Shared step panel only.

**FLW-MEC-13 Run one Mechanic visit for several SPKs, slice by slice** (REQ-MEC-011 to REQ-MEC-013, DEC-189, AC-MEC-006 to AC-MEC-009).

1. Mechanic (the header assignee, or the first eligible Mechanic who starts the run) opens a connected SPK's slice on [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>) or [`MechanicExternal`](<../../Design Artifact/steps/MechanicExternal.html#MechanicExternal>): the slice banner names the shared step and this SPK's position; the run clock is the shared header's one clock.
2. Chooses this slice's team (Internal or External), records this slice's services (catalog price read-only for Internal; vendor, description and price for External), uploads this slice's own Repair_Photo (Internal) or invoice image (External) with Before/After labels and a note.
3. `Submit slice`: this slice's own gate is checked and only this SPK's slice becomes Submitted (its successors open per its `Next step opens`); the run continues for the other connected SPKs, whose own team, services and evidence are recorded on their own slices.
4. The Planner verifies each slice for its SPK on [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) or [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>), or returns one slice with a note — only that slice reopens. SPK A completes on its own when its slice and other steps are Verified, while the header stays In Progress for SPK B; each SPK's labor and part-item effects are its own only ([`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>)).

**FLW-SA-12 Run one documentation visit for several SPKs, slice by slice** (REQ-DOC-014 to REQ-DOC-016, DEC-189, R34, AC-DOC-007 to AC-DOC-010).

1. System Admin (the header assignee, or the first eligible System Admin who starts the run) opens a connected SPK's slice on [`DocStep`](<../../Design Artifact/steps/DocStep.html#DocStep>): the slice banner names the shared step and this SPK.
2. On a **Vehicle-target** slice: renews only that SPK's vehicle document — number, issue date, `Valid until` prefilled and editable, scan, renewal cost and the receipt where the type requires it. On a **Warehouse, Pool or Workshop-target** slice: uploads one file per required target-document item with an optional note (target evidence only — no vehicle field, expiry, cost or SM-DOC).
3. `Submit slice`: this slice's own fields/files are checked; the slice is Submitted and the header stays In Progress for the other connected SPKs, whose own documents/evidence are recorded on their own slices.
4. The Planner or System Admin verifies each slice for its SPK on [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) or [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>): verifying a Vehicle-target slice applies only that vehicle document's renewal, recalculates its SM-DOC status and adds that slice's cost once to SPK A's document cost; verifying a non-vehicle slice approves its evidence only. A Return reopens only that slice and its renewal is not applied until verified; SPK A completes on its own while the header stays In Progress for SPK B.

## 6.8i Driver Call: plan the day, accept, Start work and arrive at the workshop (DEC-190, ADR-0008)

Driver Call is the opposite direction to Mobilisasi: the Driver takes the vehicle to a Workshop target of the target master, on the day the Planner put the SPK on the Maintenance Schedule, with no stooring fee. The planned day is `spk_schedule.planned_date` in Asia/Jakarta (WIB); acceptance is confirmation only and Start work is a separate action on the day (`REQ-DCL-001` to `REQ-DCL-010`, `REQ-SCH-008` to `REQ-SCH-010`, `specs/design.md` §5.50, `BR-21`).

**FLW-PLN-19 Plan a Driver Call on the Schedule, handle a rejection or reschedule and verify the step** (REQ-DCL-001 to REQ-DCL-010, REQ-SCH-008 to REQ-SCH-010, DEC-190, AC-DCL-001 to AC-DCL-012).

1. [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>) on a Vehicle-target SPK: the Steps palette offers `Driver Call` (never on a Warehouse, Pool or Workshop target, never shared). Add the step: the executor is Driver (System Admin through RL-3), the verifier Planner or System Admin; choose an active Workshop target (Address and Geopoint required) as the destination and keep or change `Geofence radius (m)` (prefilled from the target's `geofence_radius_m`, default 100, 50 to 1000 m). No stooring rate or fee is set. Submit for approval as usual; the Approver approves (T3).
2. [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>): drag the SPK card onto a day (e.g. Tuesday 2026-12-22). The card shows `Driver Call · Awaiting acceptance` and the Driver executor gets one notice to accept or reject for that day. While the card is in "Not on the schedule" the step shows `Waiting for schedule`, no notice is sent and Accept, Reject and Start are refused. The Field Coordinator alerts stay as before.
3. The Driver accepts (FLW-DRV-05): the card shows `Driver Call · Accepted` and the step is `Accepted` for 2026-12-22 — not `In Progress`, no work time, no trail. On the planned day the Driver presses Start work; the card shows `Driver Call · In progress`, then `Submitted` on arrival.
4. The Driver rejects with a required reason and an optional preferred day or note: the card shows `Driver Call · Declined — waiting for the Planner` and every Planner gets the rejection notice with the reason and request. The Planner either drags the card to another day on the Schedule — the acceptance and decline reset and the driver is notified again to accept for the new day — or replaces the driver on the step (`Assign`, `SPKDetail`); the new Driver must accept. A rejection never moves the card by itself.
5. On the planned day the Driver Starts: the map and route to the workshop, the clock and the trail run only from Start. Pause stops both; Resume continues. Arrival inside the geofence auto-submits on the server; the manual `Submit step` is always available while In Progress (including without GPS). Each Submit moves the step to `Submitted` once.
6. The Planner or System Admin opens [`DriverCall`](<../../Design Artifact/steps/DriverCall.html#DriverCall>), [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) or [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) → `Driver Call verify`: driver, workshop and address, planned day, arrival time and method (`Auto_Geofence` or `Manual`), geofence result and distance, worked and paused time, and the `Location trail` map. That panel is visible only to Planner and System Admin and every view is written to the access log; `Verify` stamps the step Verified, `Return with note` reopens it as `Returned` (the next attempt needs Start work again, and a fresh Accept if the planned day changed). A successor opens on submit under `On_Submit` or only on Verify under `After_Verified`; the SPK requests completion and completes as usual. The SPK document prints the Driver Call result rows (driver, workshop, arrival time, method) with no trail, no coordinates and no stooring line. When the card is moved or marked Missed, the acceptance is cancelled and the driver is notified again; moving it back does not revive the old acceptance.

**FLW-DRV-05 Accept or reject the announced day and press Start work on the day** (REQ-DCL-003 to REQ-DCL-005, REQ-DCL-009, REQ-MOB-011, REQ-MOB-012, AC-DCL-003 to AC-DCL-006, AC-DCL-011).

1. The Driver receives the notification `Driver Call — take <plate> to <Workshop name>` with the planned day (`Tue, 22 Dec 2026 · WIB`) and opens [`DriverCallMobile`](<../../Design Artifact/mobile/DriverCall.html#DriverCallMobile>). Before any schedule the screen shows `Waiting for schedule` with no Accept or Reject.
2. `Accept` → `Accepted for Tue, 22 Dec 2026`; the screen states that Start work opens on the planned day. On another day (WIB) `Start work` is disabled with `Start work opens on the planned day`; it is enabled for the assigned Driver on 2026-12-22.
3. `Reject` opens the bottom sheet: `Reason for rejecting (required)`, `Preferred new day (optional)`, `Note (optional)`; `Send rejection` records the decline and shows `Declined — waiting for the Planner`; the Planner is notified with the reason and the request and decides to move the SPK day or reassign the step. `Cancel` closes without sending.
4. On the planned day the Driver taps `Start work`. On first use the location-permission explainer appears (`Allow location while you are on a Driver Call`: location is recorded only between Start work and Submit, stops on Pause and at Submit, and only Planner and System Admin can see the trail; `Allow location` / `Not now`). After Start the map state opens, the clock runs and the step is `In Progress`.
5. If the Planner moves the card or the card is marked Missed, the acceptance is cancelled and the Driver is notified again to accept for the new day — the old acceptance cannot start anything. If the Planner reassigns the step, the previous Driver is refused `DRIVER_CALL_NOT_ASSIGNEE` and the new Driver accepts. A System Admin acting on behalf under RL-3 is recorded in the audit with the on-behalf flag; the field actions still need the Driver app.

**FLW-DRV-06 Travel to the workshop: map, Pause/Resume, geofence arrival or manual Submit, and privacy** (REQ-DCL-005 to REQ-DCL-008, REQ-MOB-013, REQ-MOB-014, AC-DCL-007 to AC-DCL-010, AC-DCL-012).

1. While `In Progress` and not paused, [`DriverCallMobile`](<../../Design Artifact/mobile/DriverCall.html#DriverCallMobile>) shows the map and route to the Workshop target's geopoint, the geofence ring and the running clock; the phone reports its positions to the server, which records the trail for this step and attempt only. Positions are sent only online.
2. `Pause` asks for the existing pause reason and stops the work clock and the trail; `Submit step` is disabled with `Resume to submit`. `Resume` continues both. Leaving the app offline shows `Offline — no submit until connected`; no arrival is recorded offline and the manual fallback stays available once online.
3. When the reported position is within the snapshotted geofence radius (100 m default, 50–1000 m) and the step is `In Progress` and not paused, the server validates the distance and the server time and auto-submits: the screen shows `Arrived at the workshop — Submitted automatically at 09:12 WIB` (method `Auto_Geofence`), the clock and the trail stop and the step is `Submitted`.
4. Without GPS, or outside the geofence, `Submit step` is always available while In Progress (`No GPS fix — submit manually`): it submits as `Manual` with the arrival server time and the position when one exists, and shows `Submitted at 09:12 WIB · Manual`. A second tap or a retry does not submit twice.
5. The Planner or System Admin verifies on [`DriverCall`](<../../Design Artifact/steps/DriverCall.html#DriverCall>) / [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>): the `Driver Call verify` card shows the arrival time, method, distance and the `Location trail`; every view is written to the access log. The Driver, every other role, the SPK document, the invoice and the reports never show the trail or arrival coordinates. `Verify` stamps `Verified` and opens an `After_Verified` successor; `Return with note` reopens the step as `Returned` for a new Start (and a fresh Accept after a day change). Completion follows the normal SPK cycle; the SPK document shows driver, workshop, arrival time and method with no trail, no coordinates and no stooring fee line.

## 6.8j Stock Opname via an SPK step: blind count, stop early, reasons and posting at completion (DEC-191, ADR-0009)

A Stock Opname step is available only in a Warehouse-target SPK. The Planner selects the parts and writes the instructions; the Warehouse Manager assigned to the SPK's target warehouse counts **blind** — no system quantity or variance is shown before the count is submitted — may stop early with the uncounted parts recorded not counted and never adjusted, and gives the existing reason code and a note for each counted non-zero variance. There is no separate stock-opname approval: the Planner verifies the step, the Approver approves SPK completion (T13), and only then does the variance post to the SPK's target warehouse, once. The standalone stock opname (FLW-WHM-05, FLW-APR-04) is unchanged and separate. Screen and control rules: `docs/prd/ui.md` §7.4h, `docs/prd/ui-action-map.md` C-207 to C-214; design `specs/design.md` §5.51.

**FLW-WHM-13 Count stock blind in an SPK Stock Opname step** (REQ-INV-027, REQ-INV-028, REQ-INV-031, REQ-INV-003, DEC-191, AC-INV-028, AC-INV-029, AC-INV-030, AC-INV-031, AC-INV-037).

1. The Warehouse Manager assigned to the SPK's target warehouse opens the `Stock Opname` step from [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) or its notification; [`StockOpnameSPK`](<../../Design Artifact/steps/StockOpnameSPK.html#StockOpnameSPK>) shows the title, the Warehouse target label and the Planner's instructions, then one row per selected part with `Part`, `Unit`, `Physical quantity` and a `Counted` / `Not counted` pill. There is no System quantity, Variance, average cost or stock balance on the screen or in any response to the executor. The first `Save count` claims the step and shows `In progress`.
2. The Warehouse Manager counts the physical stock (two decimals, ≥ 0; whole for pcs/set). Some parts may be finished already. Pressing `Stop counting` opens "Stop counting? <n> parts are not counted yet. They will be recorded as not counted and will not be adjusted."; after confirming, the uncounted rows are disabled with the pill `Not counted` and the summary reads `Counting stopped — X of Y parts counted · uncounted parts are not adjusted.`
3. `Submit count` opens the confirmation ("Submit the count? <m> parts are not counted; they will be recorded as not counted and are not adjusted. After submitting, the system quantity and variance are shown and the counted quantities cannot be edited."). On confirm the server writes the physical entries, takes the system quantity of the target warehouse at that moment, and reveals the result: `Partially counted — X of Y parts counted` (or `All Y parts counted`) with columns `System`, `Physical`, `Variance`, `Reason code`, `Note`. Uncounted rows show `Not counted — not adjusted`. The counted quantities are now locked.
4. Every counted row with variance ≠ 0 shows a required reason code select (`Damaged`, `Entry_Error`, `Lost`, `Found`) and a required `Note`; a zero-variance row shows `No reason needed`. Pressing `Submit step` without a reason or note is refused with the error "Choose a reason code and add a note for this variance." under that row, and the step stays `In progress`; the revealed result remains on screen. Once every non-zero variance has its reason code and note, `Submit step` sets the step `Submitted` and the opname `Pending SPK completion`; the screen is read-only ("Waiting for the Planner to verify. No stock has been adjusted yet — the variance posts only when the Approver approves SPK completion.").
5. If the Planner returns the step with a note, the Warehouse Manager sees the note on the reopened blind count, corrects the counts, submits again (the system quantity is re-read), and reasons are required again for any counted non-zero variance. If the SPK is cancelled before completion the opname is cancelled with no stock change; the part stays undeactivatable only while the count is pending (`Draft` or `Pending SPK completion`).

**FLW-PLN-20 Plan a Stock Opname step on a Warehouse-target SPK, verify it and approve completion** (REQ-INV-027, REQ-INV-029, REQ-INV-030, REQ-INV-031, REQ-INV-009, REQ-INV-003, DEC-191, AC-INV-028, AC-INV-032, AC-INV-033, AC-INV-034, AC-INV-035, AC-INV-036, AC-INV-038, AC-INV-039).

1. On a Warehouse-target SPK the Planner or System Admin opens [`CreateSPK`](<../../Design Artifact/spk/CreateSPK.html#CreateSPK>): the palette offers `Stock Opname` (never on a Vehicle, Pool or Workshop target, never as a shared step). The module section `Parts to count` requires at least one active part, searches the parts catalogue, lists the chosen parts as removable chips and takes the `Instructions for the counter`; there is no warehouse selector — the SPK target is the warehouse. The step has the ordinary general settings (Title, executor Warehouse Manager, verifier Planner, assignee, Optional, `Next step opens`) and joins the graph like any node. Save draft refuses an empty or duplicate part list under the field.
2. The SPK is submitted, approved (T3) and runs its workflow; the `Stock Opname` step opens by its gates. The Warehouse Manager counts blind (FLW-WHM-13). In [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>) the step card shows only progress before the reveal (`Nothing counted yet` / `Counting in progress`); after the reveal it shows `X of Y parts counted` and `Z variance lines`.
3. When the step is `Submitted` (opname `Pending SPK completion`), the Planner or System Admin opens [`StockOpnameSPK`](<../../Design Artifact/steps/StockOpnameSPK.html#StockOpnameSPK>)'s verify state or [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>): the result card shows the summary and every counted line's system, physical, variance, reason code and note (uncounted rows `Not counted — not adjusted`) and states "Verifying does not change stock. The variance posts only at SPK completion approval." `Verify` sets the step `Verified`; `Return with note` requires a note and reopens the step as Returned with the opname `Draft` and the note as `returned_reason` — nothing posts either way.
4. When every active step is Verified or Skipped the Planner requests completion. The Approver opens [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>): the `Stock Opname — <sa_number>` card shows the counted/uncounted summary and the variance lines with reason codes and notes, and states "Approving this completion posts the counted variances to <warehouse code> <warehouse name>." `Approve completion` posts each counted non-zero variance once to that warehouse as an `SA` stock adjustment (stock card, lots, per-warehouse Low Stock alert on a negative adjustment when at or below reorder point) and marks the opname `Approved`; `Reject` with a reason leaves the SPK `Pending_Verification` and the opname `Pending SPK completion` with nothing posted. The user who counted cannot approve the completion while the system is Live (the System Admin included): the Approve action is not offered and the decision is refused; in Setup mode the counter may approve, stamped Self-approved.
5. The variance never appears in [`ApprovalsWarehouse`](<../../Design Artifact/approvals/ApprovalsWarehouse.html#ApprovalsWarehouse>) or [`StockOpnameApproval`](<../../Design Artifact/approvals/StockOpnameApproval.html#StockOpnameApproval>) and no Approve stock opname action exists for the SPK route. Cancelling the SPK before completion cancels the opname with no posting; removing the step or skipping an Optional step while the count is unrevealed does the same. A part on a pending opname cannot be deactivated. A later mistake after completion is a new count (standalone or another SPK step, BR-16).

## 6.9 Cross-role flow: a PM service from alert to SPK document

| Order | Role | Action | Screens | Transition |
| --- | --- | --- | --- | --- |
| 1 | System | Odometer reaches the PM interval and raises a PM alert | [`DashboardPlanner`](<../../Design Artifact/dashboard/DashboardPlanner.html#DashboardPlanner>) |  |
| 2 | Planner | Creates the SPK from the alert and submits it | [`CreateSPKFromAlert`](<../../Design Artifact/spk/CreateSPKFromAlert.html#CreateSPKFromAlert>) | T1, T2 |
| 3 | Supervisor or GM | Approves creation | [`Approvals`](<../../Design Artifact/approvals/Approvals.html#Approvals>), [`ApprovalReview`](<../../Design Artifact/approvals/ApprovalReview.html#ApprovalReview>) | T3 |
| 4 | Planner | Places the SPK on a day; the Field Coordinator is alerted | [`MaintenanceSchedule`](<../../Design Artifact/schedule/MaintenanceSchedule.html#MaintenanceSchedule>), [`ScheduleDispatcher`](<../../Design Artifact/schedule/ScheduleDispatcher.html#ScheduleDispatcher>) |  |
| 5 | Warehouse Manager | Issues parts and tyres in the Stock step | [`Stock`](<../../Design Artifact/steps/Stock.html#Stock>) | T7 |
| 6 | Planner | Verifies step 1 | [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>), [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) |  |
| 7 | [Mechanic](<../../Design Artifact/steps/Mechanic.html#Mechanic>) | Does the service and fits the tyres | [`Mechanic`](<../../Design Artifact/steps/Mechanic.html#Mechanic>), [`Placement`](<../../Design Artifact/steps/Placement.html#Placement>), [`PlacementReplace`](<../../Design Artifact/steps/PlacementReplace.html#PlacementReplace>) | T11 |
| 8 | Planner | Verifies steps 2 and 3, requests completion | [`SPKDetailVerify`](<../../Design Artifact/spk/SPKDetailVerify.html#SPKDetailVerify>), [`StepVerify`](<../../Design Artifact/steps/StepVerify.html#StepVerify>) |  |
| 9 | Supervisor or GM | Approves completion | [`CompletionReview`](<../../Design Artifact/approvals/CompletionReview.html#CompletionReview>) | T13 |
| 10 | All | The SPK is Completed; the vehicle is Active again | [`SPKDetail`](<../../Design Artifact/spk/SPKDetail.html#SPKDetail>), [`SPKDocument`](<../../Design Artifact/spk/SPKDocument.html#SPKDocument>), [`VehicleSPKHistory`](<../../Design Artifact/fleet/VehicleSPKHistory.html#VehicleSPKHistory>) |  |

Side paths: a wrong part list (FLW-MEC-05, FLW-PLN-06, FLW-APR-02), a returned step (FLW-PLN-05, FLW-MEC-04), a rejection (FLW-APR-01, FLW-PLN-03), a cancellation (FLW-APR-05) and a reversal (FLW-WHM-02).
