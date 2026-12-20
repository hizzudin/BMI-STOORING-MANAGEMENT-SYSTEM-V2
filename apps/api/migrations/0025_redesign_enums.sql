-- DEC-183..DEC-192 (Plans A-G): the enums of §9.1 that the workflow redesign added ahead of the
-- features that use them, and the two Stock Transfer movements of stock_tx_t (DEC-187). No table
-- changes here. PostgreSQL 16 allows ALTER TYPE ... ADD VALUE in this transaction because no
-- statement of this file uses either new value.

CREATE TYPE target_kind_t AS ENUM ('Vehicle','Warehouse','Pool','Workshop');
CREATE TYPE next_unlock_t AS ENUM ('On_Submit','After_Verified');
CREATE TYPE junction_mode_t AS ENUM ('AND','XOR','OR');
CREATE TYPE junction_kind_t AS ENUM ('And_Split','Xor_Split','Or_Split','And_Join','Xor_Join','Or_Join');
CREATE TYPE gateway_status_t AS ENUM ('Locked','Pending','Needs_Decision','Done');
CREATE TYPE workflow_node_kind_t AS ENUM ('Step','Gateway');
CREATE TYPE junction_decision_source_t AS ENUM ('Auto','Manual','Default');
CREATE TYPE stock_transfer_status_t AS ENUM ('Draft','Sent','In_Transit','Received','Closed','Cancelled');
CREATE TYPE shared_step_status_t AS ENUM ('Draft','In_Progress','Submitted','Closed','Cancelled');
CREATE TYPE approval_route_t AS ENUM ('Standalone','SPK');

ALTER TYPE stock_tx_t ADD VALUE 'Transfer_Out';
ALTER TYPE stock_tx_t ADD VALUE 'Transfer_In';
