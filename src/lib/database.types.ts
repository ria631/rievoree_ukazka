export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "accounts": {
                  Row: {
                    "code": string,"created_at": string,"entity_id": string,"id": string,"name": string,"type": Database["public"]['Enums']["account_type"]
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"entity_id": string,"id"?: string,"name": string,"type": Database["public"]['Enums']["account_type"]
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"entity_id"?: string,"id"?: string,"name"?: string,"type"?: Database["public"]['Enums']["account_type"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounts_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"budgets": {
                  Row: {
                    "account_code": string,"amount": number,"entity_id": string,"period": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_code": string,"amount"?: number,"entity_id": string,"period": string
                  }
                  Update: {
                    "account_code"?: string,"amount"?: number,"entity_id"?: string,"period"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "budgets_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"cash_budget": {
                  Row: {
                    "amount": number,"entity_id": string,"flow": string,"period": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"entity_id": string,"flow": string,"period": string
                  }
                  Update: {
                    "amount"?: number,"entity_id"?: string,"flow"?: string,"period"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cash_budget_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"connector_files": {
                  Row: {
                    "batch_id": string | null,"connector_id": string,"created_at": string,"entity_id": string,"external_id": string,"file_name": string | null,"id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_id"?: string | null,"connector_id": string,"created_at"?: string,"entity_id": string,"external_id": string,"file_name"?: string | null,"id"?: string,"status"?: string
                  }
                  Update: {
                    "batch_id"?: string | null,"connector_id"?: string,"created_at"?: string,"entity_id"?: string,"external_id"?: string,"file_name"?: string | null,"id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connector_files_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "ingest_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "connector_files_connector_id_fkey"
      columns: ["connector_id"]
isOneToOne: false
      referencedRelation: "connectors"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "connector_files_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"connectors": {
                  Row: {
                    "config": NonNullable<Json>,"created_at": string,"cursor": string | null,"entity_id": string,"id": string,"kind": Database["public"]['Enums']["connector_kind"],"last_error": string | null,"last_sync_at": string | null,"name": string,"oauth_access_token": string | null,"oauth_expiry": string | null,"oauth_refresh_token": string | null,"owner_id": string,"status": Database["public"]['Enums']["connector_status"],"updated_at": string,"webhook_secret": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"cursor"?: string | null,"entity_id": string,"id"?: string,"kind": Database["public"]['Enums']["connector_kind"],"last_error"?: string | null,"last_sync_at"?: string | null,"name": string,"oauth_access_token"?: string | null,"oauth_expiry"?: string | null,"oauth_refresh_token"?: string | null,"owner_id": string,"status"?: Database["public"]['Enums']["connector_status"],"updated_at"?: string,"webhook_secret"?: string | null
                  }
                  Update: {
                    "config"?: NonNullable<Json>,"created_at"?: string,"cursor"?: string | null,"entity_id"?: string,"id"?: string,"kind"?: Database["public"]['Enums']["connector_kind"],"last_error"?: string | null,"last_sync_at"?: string | null,"name"?: string,"oauth_access_token"?: string | null,"oauth_expiry"?: string | null,"oauth_refresh_token"?: string | null,"owner_id"?: string,"status"?: Database["public"]['Enums']["connector_status"],"updated_at"?: string,"webhook_secret"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "connectors_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "connectors_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entities": {
                  Row: {
                    "base_currency": string,"created_at": string,"id": string,"is_active": boolean,"is_sample": boolean,"name": string,"owner_id": string | null,"slug": string
                  }
                  ComputedFields: never
                  Insert: {
                    "base_currency"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_sample"?: boolean,"name": string,"owner_id"?: string | null,"slug": string
                  }
                  Update: {
                    "base_currency"?: string,"created_at"?: string,"id"?: string,"is_active"?: boolean,"is_sample"?: boolean,"name"?: string,"owner_id"?: string | null,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entities_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entity_members": {
                  Row: {
                    "created_at": string,"entity_id": string,"granted_by": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"entity_id": string,"granted_by"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"entity_id"?: string,"granted_by"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entity_members_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entity_members_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entity_members_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ingest_batches": {
                  Row: {
                    "created_at": string,"entity_id": string,"error_summary": string | null,"file_hash": string,"file_name": string,"id": string,"period": string,"ruleset_id": string | null,"source": Database["public"]['Enums']["ingest_source"],"stats": NonNullable<Json>,"status": Database["public"]['Enums']["batch_status"],"storage_path": string,"updated_at": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"entity_id": string,"error_summary"?: string | null,"file_hash": string,"file_name": string,"id"?: string,"period": string,"ruleset_id"?: string | null,"source"?: Database["public"]['Enums']["ingest_source"],"stats"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["batch_status"],"storage_path": string,"updated_at"?: string,"uploaded_by"?: string
                  }
                  Update: {
                    "created_at"?: string,"entity_id"?: string,"error_summary"?: string | null,"file_hash"?: string,"file_name"?: string,"id"?: string,"period"?: string,"ruleset_id"?: string | null,"source"?: Database["public"]['Enums']["ingest_source"],"stats"?: NonNullable<Json>,"status"?: Database["public"]['Enums']["batch_status"],"storage_path"?: string,"updated_at"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ingest_batches_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ingest_batches_ruleset_id_fkey"
      columns: ["ruleset_id"]
isOneToOne: false
      referencedRelation: "validation_rulesets"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ingest_batches_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"ingest_queue": {
                  Row: {
                    "attempts": number,"batch_id": string,"created_at": string,"id": number,"job_type": string,"last_error": string | null,"locked_at": string | null,"locked_by": string | null,"max_attempts": number,"payload": NonNullable<Json>,"run_after": string,"status": Database["public"]['Enums']["queue_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"batch_id": string,"created_at"?: string,"id"?: never,"job_type": string,"last_error"?: string | null,"locked_at"?: string | null,"locked_by"?: string | null,"max_attempts"?: number,"payload"?: NonNullable<Json>,"run_after"?: string,"status"?: Database["public"]['Enums']["queue_status"]
                  }
                  Update: {
                    "attempts"?: number,"batch_id"?: string,"created_at"?: string,"id"?: never,"job_type"?: string,"last_error"?: string | null,"locked_at"?: string | null,"locked_by"?: string | null,"max_attempts"?: number,"payload"?: NonNullable<Json>,"run_after"?: string,"status"?: Database["public"]['Enums']["queue_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "ingest_queue_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "ingest_batches"
      referencedColumns: ["id"]
    }
                  ]
                },"invoices": {
                  Row: {
                    "amount": number,"category": string | null,"counterparty": string,"doc_no": string | null,"due_date": string,"entity_id": string,"id": string,"issued_date": string,"kind": string,"lease_id": string | null,"paid_date": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"category"?: string | null,"counterparty": string,"doc_no"?: string | null,"due_date": string,"entity_id": string,"id"?: string,"issued_date": string,"kind": string,"lease_id"?: string | null,"paid_date"?: string | null,"status"?: string
                  }
                  Update: {
                    "amount"?: number,"category"?: string | null,"counterparty"?: string,"doc_no"?: string | null,"due_date"?: string,"entity_id"?: string,"id"?: string,"issued_date"?: string,"kind"?: string,"lease_id"?: string | null,"paid_date"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoices_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoices_lease_id_fkey"
      columns: ["lease_id"]
isOneToOne: false
      referencedRelation: "leases"
      referencedColumns: ["id"]
    }
                  ]
                },"journal_entries": {
                  Row: {
                    "account_id": string,"batch_id": string,"created_at": string,"credit": number,"currency": string,"debit": number,"description": string | null,"doc_no": string | null,"entity_id": string,"flow": string | null,"id": number,"period": string,"txn_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"batch_id": string,"created_at"?: string,"credit"?: number,"currency": string,"debit"?: number,"description"?: string | null,"doc_no"?: string | null,"entity_id": string,"flow"?: string | null,"id"?: never,"period"?: never,"txn_date": string
                  }
                  Update: {
                    "account_id"?: string,"batch_id"?: string,"created_at"?: string,"credit"?: number,"currency"?: string,"debit"?: number,"description"?: string | null,"doc_no"?: string | null,"entity_id"?: string,"flow"?: string | null,"id"?: never,"period"?: never,"txn_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_entries_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_entries_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "ingest_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_entries_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"journal_staging": {
                  Row: {
                    "account_code": string | null,"account_id": string | null,"anomaly_reason": string | null,"batch_id": string,"created_at": string,"credit": number | null,"currency": string | null,"debit": number | null,"description": string | null,"entity_id": string,"id": number,"is_anomaly": boolean,"raw": NonNullable<Json>,"review_status": Database["public"]['Enums']["review_status"],"reviewed_at": string | null,"reviewed_by": string | null,"row_num": number,"txn_date": string | null,"validation_errors": Json | null,"z_score": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_code"?: string | null,"account_id"?: string | null,"anomaly_reason"?: string | null,"batch_id": string,"created_at"?: string,"credit"?: number | null,"currency"?: string | null,"debit"?: number | null,"description"?: string | null,"entity_id": string,"id"?: never,"is_anomaly"?: boolean,"raw": NonNullable<Json>,"review_status"?: Database["public"]['Enums']["review_status"],"reviewed_at"?: string | null,"reviewed_by"?: string | null,"row_num": number,"txn_date"?: string | null,"validation_errors"?: Json | null,"z_score"?: number | null
                  }
                  Update: {
                    "account_code"?: string | null,"account_id"?: string | null,"anomaly_reason"?: string | null,"batch_id"?: string,"created_at"?: string,"credit"?: number | null,"currency"?: string | null,"debit"?: number | null,"description"?: string | null,"entity_id"?: string,"id"?: never,"is_anomaly"?: boolean,"raw"?: NonNullable<Json>,"review_status"?: Database["public"]['Enums']["review_status"],"reviewed_at"?: string | null,"reviewed_by"?: string | null,"row_num"?: number,"txn_date"?: string | null,"validation_errors"?: Json | null,"z_score"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_staging_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_staging_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "ingest_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_staging_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_staging_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "created_at": string,"email": string,"id": number,"source": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"id"?: never,"source"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: never,"source"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"leases": {
                  Row: {
                    "deposit": number,"end_date": string,"entity_id": string,"id": string,"indexation_pct": number,"parking_month": number,"rent_month": number,"service_charge_month": number,"start_date": string,"tenant": string,"unit_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "deposit"?: number,"end_date": string,"entity_id": string,"id"?: string,"indexation_pct"?: number,"parking_month"?: number,"rent_month": number,"service_charge_month"?: number,"start_date": string,"tenant": string,"unit_id": string
                  }
                  Update: {
                    "deposit"?: number,"end_date"?: string,"entity_id"?: string,"id"?: string,"indexation_pct"?: number,"parking_month"?: number,"rent_month"?: number,"service_charge_month"?: number,"start_date"?: string,"tenant"?: string,"unit_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leases_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leases_unit_id_fkey"
      columns: ["unit_id"]
isOneToOne: false
      referencedRelation: "units"
      referencedColumns: ["id"]
    }
                  ]
                },"pipeline_events": {
                  Row: {
                    "actor": string | null,"batch_id": string | null,"created_at": string,"detail": NonNullable<Json>,"duration_ms": number | null,"entity_id": string,"id": number,"stage": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"batch_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"duration_ms"?: number | null,"entity_id": string,"id"?: never,"stage": string
                  }
                  Update: {
                    "actor"?: string | null,"batch_id"?: string | null,"created_at"?: string,"detail"?: NonNullable<Json>,"duration_ms"?: number | null,"entity_id"?: string,"id"?: never,"stage"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "pipeline_events_actor_fkey"
      columns: ["actor"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_events_batch_id_fkey"
      columns: ["batch_id"]
isOneToOne: false
      referencedRelation: "ingest_batches"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "pipeline_events_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"email": string,"full_name": string | null,"id": string,"is_active": boolean,"is_demo": boolean,"is_platform_staff": boolean,"role": Database["public"]['Enums']["app_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"full_name"?: string | null,"id": string,"is_active"?: boolean,"is_demo"?: boolean,"is_platform_staff"?: boolean,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"full_name"?: string | null,"id"?: string,"is_active"?: boolean,"is_demo"?: boolean,"is_platform_staff"?: boolean,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"properties": {
                  Row: {
                    "acquired_on": string | null,"address": string | null,"city": string,"entity_id": string,"id": string,"name": string,"segment": string,"valuation": number,"valuation_date": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "acquired_on"?: string | null,"address"?: string | null,"city": string,"entity_id": string,"id"?: string,"name": string,"segment": string,"valuation"?: number,"valuation_date"?: string | null
                  }
                  Update: {
                    "acquired_on"?: string | null,"address"?: string | null,"city"?: string,"entity_id"?: string,"id"?: string,"name"?: string,"segment"?: string,"valuation"?: number,"valuation_date"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"report_refresh_queue": {
                  Row: {
                    "enqueued_at": string,"entity_id": string,"period": string
                  }
                  ComputedFields: never
                  Insert: {
                    "enqueued_at"?: string,"entity_id": string,"period": string
                  }
                  Update: {
                    "enqueued_at"?: string,"entity_id"?: string,"period"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "report_refresh_queue_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"tour_feedback": {
                  Row: {
                    "created_at": string,"helpful": boolean | null,"id": number,"note": string | null,"step": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"helpful"?: boolean | null,"id"?: never,"note"?: string | null,"step"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"helpful"?: boolean | null,"id"?: never,"note"?: string | null,"step"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"units": {
                  Row: {
                    "area_m2": number,"code": string,"entity_id": string,"erv_m2": number,"floor": string | null,"id": string,"property_id": string,"use": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area_m2": number,"code": string,"entity_id": string,"erv_m2"?: number,"floor"?: string | null,"id"?: string,"property_id": string,"use": string
                  }
                  Update: {
                    "area_m2"?: number,"code"?: string,"entity_id"?: string,"erv_m2"?: number,"floor"?: string | null,"id"?: string,"property_id"?: string,"use"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "units_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "units_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"validation_rulesets": {
                  Row: {
                    "created_at": string,"created_by": string | null,"entity_id": string | null,"id": string,"is_active": boolean,"rules": NonNullable<Json>,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"entity_id"?: string | null,"id"?: string,"is_active"?: boolean,"rules": NonNullable<Json>,"version": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"entity_id"?: string | null,"id"?: string,"is_active"?: boolean,"rules"?: NonNullable<Json>,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "validation_rulesets_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "validation_rulesets_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "journal_documents": {
                  Row: {
                    "balanced": boolean | null,"batch_id": string | null,"credit": number | null,"debit": number | null,"description": string | null,"doc_no": string | null,"doc_type": string | null,"entity_id": string,"lines": number | null,"period": string | null,"txn_date": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"journal_month_summary": {
                  Row: {
                    "credit": number | null,"debit": number | null,"doc_type": string | null,"docs": number | null,"entity_id": string,"lines": number | null,"period": string | null,"unbalanced": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"report_account_monthly": {
                  Row: {
                    "account_code": string,"account_id": string,"account_name": string,"account_type": Database["public"]['Enums']["account_type"],"credit": number | null,"debit": number | null,"entity_id": string,"entry_count": number | null,"net": number | null,"period": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"report_cash_monthly": {
                  Row: {
                    "entity_id": string,"flow": string | null,"inflow": number | null,"net": number | null,"outflow": number | null,"period": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "journal_entries_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                },"report_invoice_monthly": {
                  Row: {
                    "avg_days_to_pay": number | null,"entity_id": string,"invoiced": number | null,"invoices": number | null,"kind": string,"period": string | null,"settled": number | null,"settled_on_time": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "invoices_entity_id_fkey"
      columns: ["entity_id"]
isOneToOne: false
      referencedRelation: "entities"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_flagged_account":
{ Args: { "p_account_code": string,"p_batch_id": string }; Returns: Json
                           },
"add_org_member":
{ Args: { "p_email": string,"p_entity_id": string }; Returns: Json
                           },
"admin_set_member_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user_id": string }; Returns: undefined
                           },
"admin_set_user_active":
{ Args: { "p_active": boolean,"p_user_id": string }; Returns: undefined
                           },
"am_i_super_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"approve_batch":
{ Args: { "p_batch_id": string,"p_replaces"?: string }; Returns: Json
                           },
"batch_load_preview":
{ Args: { "p_batch_id": string }; Returns: Json
                           },
"can_manage_user":
{ Args: { "p_user_id": string }; Returns: boolean
                           },
"collect_url_sync":
{ Args: { "p_request_id": number }; Returns: Json
                           },
"create_connector":
{ Args: { "p_config"?: Json,"p_entity_id": string,"p_kind": Database["public"]['Enums']["connector_kind"],"p_name": string }; Returns: Json
                           },
"create_my_entity":
{ Args: { "p_mode"?: string,"p_name": string }; Returns: Json
                           },
"delete_connector":
{ Args: { "p_id": string }; Returns: undefined
                           },
"delete_my_entity":
{ Args: { "p_entity_id": string }; Returns: undefined
                           },
"demo_session_gate":
{ Args: { "p_email"?: string,"p_ip_hash": string,"p_kind": string }; Returns: string
                           },
"do_i_own_entity":
{ Args: { "p_entity_id": string }; Returns: boolean
                           },
"ingest_connector_rows":
{ Args: { "p_connector_id": string,"p_external_id": string,"p_file_hash": string,"p_file_name": string,"p_period": string,"p_rows": Json }; Returns: Json
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"list_org_members":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mark_connector_error":
{ Args: { "p_connector_id": string,"p_error": string }; Returns: undefined
                           },
"process_uploaded_rows":
{ Args: { "p_batch_id": string,"p_rows": Json }; Returns: Json
                           },
"provision_account":
{ Args: { "p_mode": string,"p_role": Database["public"]['Enums']["app_role"] }; Returns: Json
                           },
"recheck_batch":
{ Args: { "p_batch_id": string }; Returns: Json
                           },
"reject_batch":
{ Args: { "p_batch_id": string }; Returns: Json
                           },
"remove_org_member":
{ Args: { "p_entity_id": string,"p_user_id": string }; Returns: undefined
                           },
"rename_connector":
{ Args: { "p_id": string,"p_name": string }; Returns: undefined
                           },
"rename_my_entity":
{ Args: { "p_entity_id": string,"p_name": string }; Returns: undefined
                           },
"request_contact":
{ Args: { "p_email": string }; Returns: string
                           },
"rotate_webhook_secret":
{ Args: { "p_id": string }; Returns: Json
                           },
"send_tour_feedback":
{ Args: { "p_helpful": boolean,"p_note": string,"p_step": string }; Returns: string
                           },
"service_set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"],"p_user_id": string }; Returns: undefined
                           },
"set_connector_status":
{ Args: { "p_id": string,"p_status": Database["public"]['Enums']["connector_status"] }; Returns: undefined
                           },
"set_entity_ruleset":
{ Args: { "p_entity_id": string,"p_rules": Json }; Returns: Json
                           },
"set_my_role":
{ Args: { "p_role": Database["public"]['Enums']["app_role"] }; Returns: Database["public"]['Enums']["app_role"]
                           },
"store_connector_oauth":
{ Args: { "p_access_token": string,"p_config"?: Json,"p_connector_id": string,"p_cursor": string,"p_expiry": string,"p_refresh_token": string }; Returns: undefined
                           },
"submit_batch":
{ Args: { "p_entity_id": string,"p_file_hash": string,"p_file_name": string,"p_period": string,"p_storage_path": string }; Returns: Json
                           },
"sync_url_connector":
{ Args: { "p_id": string }; Returns: Json
                           },
"upsert_accounts":
{ Args: { "p_accounts": Json,"p_entity_id": string }; Returns: number
                           }
          }
          Enums: {
            "account_type": "asset"|"liability"|"equity"|"revenue"|"expense","app_role": "super_admin"|"admin"|"manager"|"viewer","batch_status": "received"|"queued"|"validating"|"transforming"|"awaiting_review"|"approved"|"loading"|"loaded"|"rejected"|"failed","connector_kind": "gdrive"|"webhook"|"url","connector_status": "pending_auth"|"active"|"paused"|"error","ingest_source": "manual"|"gdrive"|"webhook"|"url","queue_status": "pending"|"processing"|"done"|"failed","review_status": "pending"|"flagged"|"approved"|"rejected"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "account_type": ["asset", "liability", "equity", "revenue", "expense"],"app_role": ["super_admin", "admin", "manager", "viewer"],"batch_status": ["received", "queued", "validating", "transforming", "awaiting_review", "approved", "loading", "loaded", "rejected", "failed"],"connector_kind": ["gdrive", "webhook", "url"],"connector_status": ["pending_auth", "active", "paused", "error"],"ingest_source": ["manual", "gdrive", "webhook", "url"],"queue_status": ["pending", "processing", "done", "failed"],"review_status": ["pending", "flagged", "approved", "rejected"]
          }
        }
} as const
