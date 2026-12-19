
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "access_entries": {
                  Row: {
                    "claimed_at": string,"first_name": string,"id": string,"ip_hash": string | null,"last_name": string,"seq": number,"tenant_id": string,"token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "claimed_at"?: string,"first_name": string,"id"?: string,"ip_hash"?: string | null,"last_name": string,"seq": number,"tenant_id": string,"token_hash": string
                  }
                  Update: {
                    "claimed_at"?: string,"first_name"?: string,"id"?: string,"ip_hash"?: string | null,"last_name"?: string,"seq"?: number,"tenant_id"?: string,"token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "access_entries_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"access_portal_config": {
                  Row: {
                    "capacity": number,"mode": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity"?: number,"mode"?: string,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "capacity"?: number,"mode"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "access_portal_config_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"appointments": {
                  Row: {
                    "contact_id": string,"created_at": string,"created_by": string | null,"doctor_id": string,"ends_at": string,"fee_amount": number | null,"id": string,"intake": Json | null,"lead_id": string | null,"meeting_url": string | null,"member_id": string | null,"notes": string | null,"origin": string,"payment_proof": Json | null,"starts_at": string,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"created_at"?: string,"created_by"?: string | null,"doctor_id": string,"ends_at": string,"fee_amount"?: number | null,"id"?: string,"intake"?: Json | null,"lead_id"?: string | null,"meeting_url"?: string | null,"member_id"?: string | null,"notes"?: string | null,"origin"?: string,"payment_proof"?: Json | null,"starts_at": string,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string,"ends_at"?: string,"fee_amount"?: number | null,"id"?: string,"intake"?: Json | null,"lead_id"?: string | null,"meeting_url"?: string | null,"member_id"?: string | null,"notes"?: string | null,"origin"?: string,"payment_proof"?: Json | null,"starts_at"?: string,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "appointments_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "appointments_doctor_id_fkey"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "appointments_lead_id_fkey"
      columns: ["tenant_id","lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "appointments_member_id_fkey"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "appointments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"asociacion_borradores": {
                  Row: {
                    "code_attempts": number,"code_hash": string | null,"conversation_id": string,"created_at": string,"data": NonNullable<Json>,"expires_at": string | null,"id": string,"links_issued": number,"links_window_start": string | null,"tenant_id": string,"token_hash": string | null,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code_attempts"?: number,"code_hash"?: string | null,"conversation_id": string,"created_at"?: string,"data"?: NonNullable<Json>,"expires_at"?: string | null,"id"?: string,"links_issued"?: number,"links_window_start"?: string | null,"tenant_id"?: string,"token_hash"?: string | null,"used_at"?: string | null
                  }
                  Update: {
                    "code_attempts"?: number,"code_hash"?: string | null,"conversation_id"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"expires_at"?: string | null,"id"?: string,"links_issued"?: number,"links_window_start"?: string | null,"tenant_id"?: string,"token_hash"?: string | null,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asociacion_borradores_conversation_id_fkey"
      columns: ["tenant_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "asociacion_borradores_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"business_settings": {
                  Row: {
                    "key": string,"tenant_id": string,"updated_at": string,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"tenant_id"?: string,"updated_at"?: string,"value": NonNullable<Json>
                  }
                  Update: {
                    "key"?: string,"tenant_id"?: string,"updated_at"?: string,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "business_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"case_events": {
                  Row: {
                    "case_id": string,"channel": string | null,"created_at": string,"from_status": string | null,"id": string,"message": string | null,"scheduled_for": string | null,"status": string,"tenant_id": string,"to_status": string | null,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "case_id": string,"channel"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"message"?: string | null,"scheduled_for"?: string | null,"status"?: string,"tenant_id"?: string,"to_status"?: string | null,"type": string
                  }
                  Update: {
                    "case_id"?: string,"channel"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"message"?: string | null,"scheduled_for"?: string | null,"status"?: string,"tenant_id"?: string,"to_status"?: string | null,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "case_events_case_id_fkey"
      columns: ["tenant_id","case_id"]
isOneToOne: false
      referencedRelation: "reprocann_cases"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "case_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"clinical_admissions": {
                  Row: {
                    "baseline_pain_avg": number | null,"baseline_pain_worst": number | null,"baseline_qol": number | null,"created_at": string,"created_by": string | null,"diagnosis": string | null,"id": string,"medications": string | null,"member_id": string,"notes": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "baseline_pain_avg"?: number | null,"baseline_pain_worst"?: number | null,"baseline_qol"?: number | null,"created_at"?: string,"created_by"?: string | null,"diagnosis"?: string | null,"id"?: string,"medications"?: string | null,"member_id": string,"notes"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "baseline_pain_avg"?: number | null,"baseline_pain_worst"?: number | null,"baseline_qol"?: number | null,"created_at"?: string,"created_by"?: string | null,"diagnosis"?: string | null,"id"?: string,"medications"?: string | null,"member_id"?: string,"notes"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clinical_admissions_member_fk"
      columns: ["tenant_id","member_id"]
isOneToOne: true
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_admissions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"clinical_documents": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"doctor_id": string | null,"id": string,"issued_on": string,"kind": string,"member_id": string,"tenant_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string | null,"id"?: string,"issued_on"?: string,"kind": string,"member_id": string,"tenant_id"?: string,"title": string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string | null,"id"?: string,"issued_on"?: string,"kind"?: string,"member_id"?: string,"tenant_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clinical_documents_doctor_fk"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_documents_member_fk"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_documents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"clinical_evolutions": {
                  Row: {
                    "adverse_effects": string | null,"ai_summary": Json | null,"attachments": NonNullable<Json>,"created_at": string,"created_by": string | null,"doctor_id": string | null,"edit_history": NonNullable<Json>,"eva_score": number | null,"evolved_on": string,"id": string,"improvement_percent": number | null,"member_id": string,"next_follow_up_on": string | null,"notes": string | null,"template_data": NonNullable<Json>,"template_id": string | null,"tenant_id": string,"title": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "adverse_effects"?: string | null,"ai_summary"?: Json | null,"attachments"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string | null,"edit_history"?: NonNullable<Json>,"eva_score"?: number | null,"evolved_on"?: string,"id"?: string,"improvement_percent"?: number | null,"member_id": string,"next_follow_up_on"?: string | null,"notes"?: string | null,"template_data"?: NonNullable<Json>,"template_id"?: string | null,"tenant_id"?: string,"title": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "adverse_effects"?: string | null,"ai_summary"?: Json | null,"attachments"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string | null,"edit_history"?: NonNullable<Json>,"eva_score"?: number | null,"evolved_on"?: string,"id"?: string,"improvement_percent"?: number | null,"member_id"?: string,"next_follow_up_on"?: string | null,"notes"?: string | null,"template_data"?: NonNullable<Json>,"template_id"?: string | null,"tenant_id"?: string,"title"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "clinical_evolutions_doctor_fk"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_evolutions_member_fk"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_evolutions_template_fk"
      columns: ["tenant_id","template_id"]
isOneToOne: false
      referencedRelation: "clinical_templates"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "clinical_evolutions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"clinical_templates": {
                  Row: {
                    "active": boolean,"body": string | null,"created_at": string,"created_by": string | null,"description": string | null,"fields": NonNullable<Json>,"id": string,"kind": string,"name": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"body"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"fields"?: NonNullable<Json>,"id"?: string,"kind": string,"name": string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"body"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"fields"?: NonNullable<Json>,"id"?: string,"kind"?: string,"name"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clinical_templates_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"consents": {
                  Row: {
                    "accepted_at": string,"contact_id": string | null,"id": string,"kind": string,"tenant_id": string,"text_version": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"contact_id"?: string | null,"id"?: string,"kind": string,"tenant_id"?: string,"text_version"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string,"contact_id"?: string | null,"id"?: string,"kind"?: string,"tenant_id"?: string,"text_version"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consents_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "consents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"contacts": {
                  Row: {
                    "created_at": string,"display_name": string | null,"email": string | null,"id": string,"phone": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id"?: string,"phone"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id"?: string,"phone"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "contacts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"conversations": {
                  Row: {
                    "assigned_to": string | null,"bot_active": boolean,"bot_lock_until": string | null,"bot_nudged_at": string | null,"bot_state": string | null,"bot_waiting_since": string | null,"channel": string,"contact_handle": string | null,"contact_id": string | null,"contact_name": string | null,"created_at": string,"external_id": string,"handled_by": string,"id": string,"last_inbound_at": string | null,"last_message_at": string | null,"last_message_preview": string | null,"lead_id": string | null,"starred_at": string | null,"tenant_id": string,"unread": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"bot_active"?: boolean,"bot_lock_until"?: string | null,"bot_nudged_at"?: string | null,"bot_state"?: string | null,"bot_waiting_since"?: string | null,"channel": string,"contact_handle"?: string | null,"contact_id"?: string | null,"contact_name"?: string | null,"created_at"?: string,"external_id": string,"handled_by"?: string,"id"?: string,"last_inbound_at"?: string | null,"last_message_at"?: string | null,"last_message_preview"?: string | null,"lead_id"?: string | null,"starred_at"?: string | null,"tenant_id"?: string,"unread"?: number
                  }
                  Update: {
                    "assigned_to"?: string | null,"bot_active"?: boolean,"bot_lock_until"?: string | null,"bot_nudged_at"?: string | null,"bot_state"?: string | null,"bot_waiting_since"?: string | null,"channel"?: string,"contact_handle"?: string | null,"contact_id"?: string | null,"contact_name"?: string | null,"created_at"?: string,"external_id"?: string,"handled_by"?: string,"id"?: string,"last_inbound_at"?: string | null,"last_message_at"?: string | null,"last_message_preview"?: string | null,"lead_id"?: string | null,"starred_at"?: string | null,"tenant_id"?: string,"unread"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_assigned_to_fkey"
      columns: ["tenant_id","assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "conversations_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "conversations_lead_id_fkey"
      columns: ["tenant_id","lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "conversations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"dispensations": {
                  Row: {
                    "created_at": string,"dispensed_at": string,"dispensed_by": string | null,"id": string,"member_dni": string,"member_id": string,"member_name": string,"notes": string | null,"product": string,"quantity": number,"strain_id": string | null,"strain_name": string,"tenant_id": string,"ticket_number": number,"unit": string,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dispensed_at"?: string,"dispensed_by"?: string | null,"id"?: string,"member_dni": string,"member_id": string,"member_name": string,"notes"?: string | null,"product"?: string,"quantity": number,"strain_id"?: string | null,"strain_name": string,"tenant_id"?: string,"ticket_number": number,"unit"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"dispensed_at"?: string,"dispensed_by"?: string | null,"id"?: string,"member_dni"?: string,"member_id"?: string,"member_name"?: string,"notes"?: string | null,"product"?: string,"quantity"?: number,"strain_id"?: string | null,"strain_name"?: string,"tenant_id"?: string,"ticket_number"?: number,"unit"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "dispensations_dispensed_by_fkey"
      columns: ["tenant_id","dispensed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "dispensations_member_id_fkey"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "dispensations_strain_id_fkey"
      columns: ["tenant_id","strain_id"]
isOneToOne: false
      referencedRelation: "strains"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "dispensations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"doctor_availability": {
                  Row: {
                    "active": boolean,"date": string | null,"doctor_id": string,"end_time": string,"id": string,"slot_minutes": number,"start_time": string,"tenant_id": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"date"?: string | null,"doctor_id": string,"end_time": string,"id"?: string,"slot_minutes"?: number,"start_time": string,"tenant_id"?: string,"weekday": number
                  }
                  Update: {
                    "active"?: boolean,"date"?: string | null,"doctor_id"?: string,"end_time"?: string,"id"?: string,"slot_minutes"?: number,"start_time"?: string,"tenant_id"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "doctor_availability_doctor_id_fkey"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "doctor_availability_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"doctor_time_off": {
                  Row: {
                    "date": string,"doctor_id": string,"end_time": string | null,"id": string,"reason": string | null,"start_time": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"doctor_id": string,"end_time"?: string | null,"id"?: string,"reason"?: string | null,"start_time"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "date"?: string,"doctor_id"?: string,"end_time"?: string | null,"id"?: string,"reason"?: string | null,"start_time"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "doctor_time_off_doctor_id_fkey"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "doctor_time_off_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"doctors": {
                  Row: {
                    "active": boolean,"address": string | null,"avatar_url": string | null,"bio": string | null,"birth_date": string | null,"city": string | null,"created_at": string,"credentials": NonNullable<Json>,"cuit": string | null,"degree_title": string | null,"dni": string | null,"documents": NonNullable<Json>,"email": string | null,"especialidad": string | null,"fee_amount": number | null,"full_name": string,"graduation_year": number | null,"id": string,"matricula": string | null,"matricula_jurisdiction": string | null,"notes": string | null,"payment_info": Json | null,"phone": string | null,"province": string | null,"refeps": string | null,"reprocann_prescriber": string | null,"schedule_mode": string,"signature_path": string | null,"tenant_id": string,"university": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"address"?: string | null,"avatar_url"?: string | null,"bio"?: string | null,"birth_date"?: string | null,"city"?: string | null,"created_at"?: string,"credentials"?: NonNullable<Json>,"cuit"?: string | null,"degree_title"?: string | null,"dni"?: string | null,"documents"?: NonNullable<Json>,"email"?: string | null,"especialidad"?: string | null,"fee_amount"?: number | null,"full_name": string,"graduation_year"?: number | null,"id"?: string,"matricula"?: string | null,"matricula_jurisdiction"?: string | null,"notes"?: string | null,"payment_info"?: Json | null,"phone"?: string | null,"province"?: string | null,"refeps"?: string | null,"reprocann_prescriber"?: string | null,"schedule_mode"?: string,"signature_path"?: string | null,"tenant_id"?: string,"university"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"address"?: string | null,"avatar_url"?: string | null,"bio"?: string | null,"birth_date"?: string | null,"city"?: string | null,"created_at"?: string,"credentials"?: NonNullable<Json>,"cuit"?: string | null,"degree_title"?: string | null,"dni"?: string | null,"documents"?: NonNullable<Json>,"email"?: string | null,"especialidad"?: string | null,"fee_amount"?: number | null,"full_name"?: string,"graduation_year"?: number | null,"id"?: string,"matricula"?: string | null,"matricula_jurisdiction"?: string | null,"notes"?: string | null,"payment_info"?: Json | null,"phone"?: string | null,"province"?: string | null,"refeps"?: string | null,"reprocann_prescriber"?: string | null,"schedule_mode"?: string,"signature_path"?: string | null,"tenant_id"?: string,"university"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "doctors_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"accounting_accounts": {
                  Row: {
                    "active": boolean,"code": string,"created_at": string,"id": string,"kind": string,"name": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"code": string,"created_at"?: string,"id"?: string,"kind": string,"name": string,"tenant_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"code"?: string,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"tenant_id"?: string
                  }
                  Relationships: []
                },
                "donations": {
                  Row: {
                    "amount": number,"campaign": string | null,"created_at": string,"created_by": string | null,"donor_dni_cuit": string | null,"donor_member_id": string | null,"donor_name": string,"id": string,"movement_id": string,"receipt_number": number,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"campaign"?: string | null,"created_at"?: string,"created_by"?: string | null,"donor_dni_cuit"?: string | null,"donor_member_id"?: string | null,"donor_name": string,"id"?: string,"movement_id": string,"receipt_number": number,"tenant_id"?: string
                  }
                  Update: {
                    "amount"?: number,"campaign"?: string | null,"created_at"?: string,"created_by"?: string | null,"donor_dni_cuit"?: string | null,"donor_member_id"?: string | null,"donor_name"?: string,"id"?: string,"movement_id"?: string,"receipt_number"?: number,"tenant_id"?: string
                  }
                  Relationships: []
                },
                "reconciliations": {
                  Row: {
                    "id": string,"line_id": string,"movement_id": string,"reconciled_at": string,"reconciled_by": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"line_id": string,"movement_id": string,"reconciled_at"?: string,"reconciled_by"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "id"?: string,"line_id"?: string,"movement_id"?: string,"reconciled_at"?: string,"reconciled_by"?: string | null,"tenant_id"?: string
                  }
                  Relationships: []
                },
                "statement_imports": {
                  Row: {
                    "account_id": string,"created_at": string,"filename": string,"id": string,"imported_by": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"filename": string,"id"?: string,"imported_by"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"filename"?: string,"id"?: string,"imported_by"?: string | null,"tenant_id"?: string
                  }
                  Relationships: []
                },
                "statement_lines": {
                  Row: {
                    "account_id": string,"amount": number,"description": string,"id": string,"import_id": string,"line_hash": string,"occurred_on": string,"reference": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"description"?: string,"id"?: string,"import_id": string,"line_hash": string,"occurred_on": string,"reference"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"description"?: string,"id"?: string,"import_id"?: string,"line_hash"?: string,"occurred_on"?: string,"reference"?: string | null,"tenant_id"?: string
                  }
                  Relationships: []
                },
                "finance_accounts": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"name": string,"opening_balance": number,"tenant_id": string,"active": boolean,"channel": string | null,"institution": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"name": string,"opening_balance"?: number,"tenant_id"?: string,"active"?: boolean,"channel"?: string | null,"institution"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"opening_balance"?: number,"tenant_id"?: string,"active"?: boolean,"channel"?: string | null,"institution"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_accounts_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_categories": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"kind": string,"name": string,"system": boolean,"tenant_id": string,"accounting_account_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"kind": string,"name": string,"system"?: boolean,"tenant_id"?: string,"accounting_account_id"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"system"?: boolean,"tenant_id"?: string,"accounting_account_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_categories_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"finance_movements": {
                  Row: {
                    "account_id": string,"amount": number,"category_id": string | null,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"kind": string,"member_id": string | null,"occurred_on": string,"tenant_id": string,"transfer_group_id": string | null,"accounting_account_id": string | null,"channel": string | null,"delivery_mode": string | null,"locality": string | null,"payment_method": string | null,"province": string | null,"received_by": string | null,"source_id": string | null,"source_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind": string,"member_id"?: string | null,"occurred_on"?: string,"tenant_id"?: string,"transfer_group_id"?: string | null,"accounting_account_id"?: string | null,"channel"?: string | null,"delivery_mode"?: string | null,"locality"?: string | null,"payment_method"?: string | null,"province"?: string | null,"received_by"?: string | null,"source_id"?: string | null,"source_type"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind"?: string,"member_id"?: string | null,"occurred_on"?: string,"tenant_id"?: string,"transfer_group_id"?: string | null,"accounting_account_id"?: string | null,"channel"?: string | null,"delivery_mode"?: string | null,"locality"?: string | null,"payment_method"?: string | null,"province"?: string | null,"received_by"?: string | null,"source_id"?: string | null,"source_type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_movements_account_id_fkey"
      columns: ["tenant_id","account_id"]
isOneToOne: false
      referencedRelation: "finance_accounts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "finance_movements_category_id_fkey"
      columns: ["tenant_id","category_id"]
isOneToOne: false
      referencedRelation: "finance_categories"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "finance_movements_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "finance_movements_member_id_fkey"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "finance_movements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"data": Json | null,"id": string,"kind": string,"lead_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"kind": string,"lead_id": string,"tenant_id"?: string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"kind"?: string,"lead_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_events_actor_id_fkey"
      columns: ["tenant_id","actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "lead_events_lead_id_fkey"
      columns: ["tenant_id","lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "lead_events_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_firmas": {
                  Row: {
                    "created_at": string,"firma": string,"firmada_at": string,"hash": string,"id": string,"kind": string,"lead_id": string,"tenant_id": string,"texto": string,"version": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"firma": string,"firmada_at": string,"hash": string,"id"?: string,"kind": string,"lead_id": string,"tenant_id"?: string,"texto": string,"version": string
                  }
                  Update: {
                    "created_at"?: string,"firma"?: string,"firmada_at"?: string,"hash"?: string,"id"?: string,"kind"?: string,"lead_id"?: string,"tenant_id"?: string,"texto"?: string,"version"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_firmas_tenant_id_lead_id_fkey"
      columns: ["tenant_id","lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "lead_firmas_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "assigned_to": string | null,"channel_source": string | null,"classification": string | null,"codigo_vinculacion": string | null,"contact_id": string | null,"converted_member_id": string | null,"created_at": string,"diagnostico": string | null,"dj_firma": string | null,"dj_firmada_at": string | null,"dj_hash": string | null,"dj_texto": string | null,"dj_version": string | null,"dni": string | null,"domicilio": string | null,"edad": number | null,"id": string,"localidad": string | null,"medico_matricula": string | null,"medico_tratante": string | null,"notes": string | null,"numero_tramite": string | null,"provincia": string | null,"status": string,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"channel_source"?: string | null,"classification"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string | null,"converted_member_id"?: string | null,"created_at"?: string,"diagnostico"?: string | null,"dj_firma"?: string | null,"dj_firmada_at"?: string | null,"dj_hash"?: string | null,"dj_texto"?: string | null,"dj_version"?: string | null,"dni"?: string | null,"domicilio"?: string | null,"edad"?: number | null,"id"?: string,"localidad"?: string | null,"medico_matricula"?: string | null,"medico_tratante"?: string | null,"notes"?: string | null,"numero_tramite"?: string | null,"provincia"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"channel_source"?: string | null,"classification"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string | null,"converted_member_id"?: string | null,"created_at"?: string,"diagnostico"?: string | null,"dj_firma"?: string | null,"dj_firmada_at"?: string | null,"dj_hash"?: string | null,"dj_texto"?: string | null,"dj_version"?: string | null,"dni"?: string | null,"domicilio"?: string | null,"edad"?: number | null,"id"?: string,"localidad"?: string | null,"medico_matricula"?: string | null,"medico_tratante"?: string | null,"notes"?: string | null,"numero_tramite"?: string | null,"provincia"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_assigned_to_fkey"
      columns: ["tenant_id","assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "leads_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "leads_converted_member_id_fkey"
      columns: ["tenant_id","converted_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "leads_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"login_throttle": {
                  Row: {
                    "failures": number,"ip": unknown,"last_failure_at": string,"locked_until": string | null,"login_email": string,"tenant_id": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "failures"?: number,"ip": unknown,"last_failure_at"?: string,"locked_until"?: string | null,"login_email": string,"tenant_id": string,"window_start"?: string
                  }
                  Update: {
                    "failures"?: number,"ip"?: unknown,"last_failure_at"?: string,"locked_until"?: string | null,"login_email"?: string,"tenant_id"?: string,"window_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "login_throttle_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"mcp_audit": {
                  Row: {
                    "args_summary": Json,"at": string,"connection_id": string,"duration_ms": number,"id": string,"ip": string | null,"proposal_id": string | null,"result": string,"row_count": number,"tenant_id": string,"tool": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "args_summary": Json,"at"?: string,"connection_id": string,"duration_ms"?: number,"id"?: string,"ip"?: string | null,"proposal_id"?: string | null,"result": string,"row_count"?: number,"tenant_id"?: string,"tool": string,"user_id": string
                  }
                  Update: {
                    "args_summary"?: Json,"at"?: string,"connection_id"?: string,"duration_ms"?: number,"id"?: string,"ip"?: string | null,"proposal_id"?: string | null,"result"?: string,"row_count"?: number,"tenant_id"?: string,"tool"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"mcp_connections": {
                  Row: {
                    "auth_ip": string | null,"auth_user_agent": string | null,"authorized_at": string | null,"consent_version": string | null,"created_at": string,"end_reason": string | null,"ended_at": string | null,"ended_by": string | null,"id": string,"label": string,"last_client": string | null,"last_used_at": string | null,"last_used_ip": string | null,"pending_expires_at": string,"request_count": number,"status": string,"tenant_id": string,"token_hash": string,"user_id": string,"web_session_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_ip"?: string | null,"auth_user_agent"?: string | null,"authorized_at"?: string | null,"consent_version"?: string | null,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"label": string,"last_client"?: string | null,"last_used_at"?: string | null,"last_used_ip"?: string | null,"pending_expires_at": string,"request_count"?: number,"status"?: string,"tenant_id"?: string,"token_hash": string,"user_id": string,"web_session_id"?: string | null
                  }
                  Update: {
                    "auth_ip"?: string | null,"auth_user_agent"?: string | null,"authorized_at"?: string | null,"consent_version"?: string | null,"created_at"?: string,"end_reason"?: string | null,"ended_at"?: string | null,"ended_by"?: string | null,"id"?: string,"label"?: string,"last_client"?: string | null,"last_used_at"?: string | null,"last_used_ip"?: string | null,"pending_expires_at"?: string,"request_count"?: number,"status"?: string,"tenant_id"?: string,"token_hash"?: string,"user_id"?: string,"web_session_id"?: string | null
                  }
                  Relationships: []
                },"mcp_proposals": {
                  Row: {
                    "action": string,"args": Json,"connection_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"expires_at": string,"id": string,"result": Json | null,"status": string,"summary": string,"tenant_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"args"?: Json,"connection_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at": string,"id"?: string,"result"?: Json | null,"status"?: string,"summary": string,"tenant_id"?: string,"user_id": string
                  }
                  Update: {
                    "action"?: string,"args"?: Json,"connection_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"expires_at"?: string,"id"?: string,"result"?: Json | null,"status"?: string,"summary"?: string,"tenant_id"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"mcp_settings": {
                  Row: {
                    "connection_idle_min": number,"enabled": boolean,"enabled_at": string | null,"enabled_by": string | null,"org_notice_version": string | null,"session_idle_min": number,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "connection_idle_min"?: number,"enabled"?: boolean,"enabled_at"?: string | null,"enabled_by"?: string | null,"org_notice_version"?: string | null,"session_idle_min"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "connection_idle_min"?: number,"enabled"?: boolean,"enabled_at"?: string | null,"enabled_by"?: string | null,"org_notice_version"?: string | null,"session_idle_min"?: number,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: []
                },"panel_activity": {
                  Row: {
                    "last_seen_at": string,"session_id": string,"tenant_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "last_seen_at"?: string,"session_id": string,"tenant_id"?: string,"user_id": string
                  }
                  Update: {
                    "last_seen_at"?: string,"session_id"?: string,"tenant_id"?: string,"user_id"?: string
                  }
                  Relationships: []
                },"member_onboarding": {
                  Row: {
                    "alta_amount": number | null,"alta_credit": number,"alta_credit_used": number,"assigned_to": string | null,"created_at": string,"due_at": string | null,"id": string,"lead_id": string,"legajo_confirmed_at": string | null,"legajo_sent_at": string | null,"member_id": string | null,"notes": string | null,"step": string,"step_changed_at": string,"tenant_id": string,"terms_accepted_at": string | null,"terms_snapshot": Json | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alta_amount"?: number | null,"alta_credit"?: number,"alta_credit_used"?: number,"assigned_to"?: string | null,"created_at"?: string,"due_at"?: string | null,"id"?: string,"lead_id": string,"legajo_confirmed_at"?: string | null,"legajo_sent_at"?: string | null,"member_id"?: string | null,"notes"?: string | null,"step"?: string,"step_changed_at"?: string,"tenant_id"?: string,"terms_accepted_at"?: string | null,"terms_snapshot"?: Json | null,"updated_at"?: string
                  }
                  Update: {
                    "alta_amount"?: number | null,"alta_credit"?: number,"alta_credit_used"?: number,"assigned_to"?: string | null,"created_at"?: string,"due_at"?: string | null,"id"?: string,"lead_id"?: string,"legajo_confirmed_at"?: string | null,"legajo_sent_at"?: string | null,"member_id"?: string | null,"notes"?: string | null,"step"?: string,"step_changed_at"?: string,"tenant_id"?: string,"terms_accepted_at"?: string | null,"terms_snapshot"?: Json | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_onboarding_lead_fk"
      columns: ["tenant_id","lead_id"]
isOneToOne: true
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "member_onboarding_member_fk"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "member_onboarding_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"member_payments": {
                  Row: {
                    "amount": number,"credit_applied": number,"created_at": string,"created_by": string | null,"id": string,"member_id": string,"movement_id": string | null,"paid_on": string,"period": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"credit_applied"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"member_id": string,"movement_id": string | null,"paid_on"?: string,"period": string,"tenant_id"?: string
                  }
                  Update: {
                    "amount"?: number,"credit_applied"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"member_id"?: string,"movement_id"?: string | null,"paid_on"?: string,"period"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_payments_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "member_payments_member_id_fkey"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "member_payments_movement_id_fkey"
      columns: ["tenant_id","movement_id"]
isOneToOne: false
      referencedRelation: "finance_movements"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "member_payments_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"members": {
                  Row: {
                    "address": string | null,"birth_date": string | null,"contact_id": string,"created_at": string,"cultivation_active": boolean,"delegated_doctor_ids": string[],"dni": string,"fee_amount": number | null,"fee_period": string | null,"first_name": string,"id": string,"joined_at": string,"last_name": string,"last_payment_at": string | null,"legajo": unknown,"member_type": string,"membership_plan_slug": string | null,"next_due_date": string | null,"notes": string | null,"origin": string,"province": string | null,"source_lead_id": string | null,"status": string,"tenant_id": string,"transfer_log": unknown,"treating_doctor_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"birth_date"?: string | null,"contact_id": string,"created_at"?: string,"cultivation_active"?: boolean,"delegated_doctor_ids"?: string[],"dni": string,"fee_amount"?: number | null,"fee_period"?: string | null,"first_name": string,"id"?: string,"joined_at"?: string,"last_name": string,"last_payment_at"?: string | null,"legajo"?: unknown,"member_type"?: string,"membership_plan_slug"?: string | null,"next_due_date"?: string | null,"notes"?: string | null,"origin": string,"province"?: string | null,"source_lead_id"?: string | null,"status"?: string,"tenant_id"?: string,"transfer_log"?: unknown,"treating_doctor_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"birth_date"?: string | null,"contact_id"?: string,"created_at"?: string,"cultivation_active"?: boolean,"delegated_doctor_ids"?: string[],"dni"?: string,"fee_amount"?: number | null,"fee_period"?: string | null,"first_name"?: string,"id"?: string,"joined_at"?: string,"last_name"?: string,"last_payment_at"?: string | null,"legajo"?: unknown,"member_type"?: string,"membership_plan_slug"?: string | null,"next_due_date"?: string | null,"notes"?: string | null,"origin"?: string,"province"?: string | null,"source_lead_id"?: string | null,"status"?: string,"tenant_id"?: string,"transfer_log"?: unknown,"treating_doctor_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "members_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "members_source_lead_id_fkey"
      columns: ["tenant_id","source_lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "members_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "conversation_id": string,"created_at": string,"direction": string,"external_id": string | null,"id": string,"media_type": string | null,"media_url": string | null,"reaction_in": string | null,"reaction_out": string | null,"status": string | null,"tenant_id": string,"text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string,"direction": string,"external_id"?: string | null,"id"?: string,"media_type"?: string | null,"media_url"?: string | null,"reaction_in"?: string | null,"reaction_out"?: string | null,"status"?: string | null,"tenant_id"?: string,"text"?: string | null
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string,"direction"?: string,"external_id"?: string | null,"id"?: string,"media_type"?: string | null,"media_url"?: string | null,"reaction_in"?: string | null,"reaction_out"?: string | null,"status"?: string | null,"tenant_id"?: string,"text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["tenant_id","conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "messages_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"org_documents": {
                  Row: {
                    "doc_key": string,"file_name": string,"file_path": string,"id": string,"mime": string,"size_bytes": number,"tenant_id": string,"uploaded_at": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "doc_key": string,"file_name": string,"file_path": string,"id"?: string,"mime": string,"size_bytes": number,"tenant_id"?: string,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "doc_key"?: string,"file_name"?: string,"file_path"?: string,"id"?: string,"mime"?: string,"size_bytes"?: number,"tenant_id"?: string,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_documents_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "org_documents_uploaded_by_fkey"
      columns: ["tenant_id","uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    }
                  ]
                },"password_resets": {
                  Row: {
                    "auth_user_id": string,"created_at": string,"expires_at": string,"id": string,"kind": string,"tenant_id": string,"token_hash": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id": string,"created_at"?: string,"expires_at": string,"id"?: string,"kind": string,"tenant_id": string,"token_hash": string,"used_at"?: string | null
                  }
                  Update: {
                    "auth_user_id"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"kind"?: string,"tenant_id"?: string,"token_hash"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "password_resets_tenant_id_auth_user_id_fkey"
      columns: ["tenant_id","auth_user_id"]
isOneToOne: false
      referencedRelation: "tenant_users"
      referencedColumns: ["tenant_id","auth_user_id"]
    },{
      foreignKeyName: "password_resets_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"plans": {
                  Row: {
                    "active": boolean,"created_at": string,"hard_block": boolean,"id": string,"members_max": number | null,"messages_month": number | null,"name": string,"nlu_month": number | null,"staff_max": number | null,"storage_mb": number | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"hard_block"?: boolean,"id"?: string,"members_max"?: number | null,"messages_month"?: number | null,"name": string,"nlu_month"?: number | null,"staff_max"?: number | null,"storage_mb"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"hard_block"?: boolean,"id"?: string,"members_max"?: number | null,"messages_month"?: number | null,"name"?: string,"nlu_month"?: number | null,"staff_max"?: number | null,"storage_mb"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_admins": {
                  Row: {
                    "auth_user_id": string,"created_at": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth_user_id": string,"created_at"?: string,"role": string
                  }
                  Update: {
                    "auth_user_id"?: string,"created_at"?: string,"role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"platform_alerts": {
                  Row: {
                    "at": string,"count": number,"dedupe_key": string | null,"id": number,"kind": string,"last_at": string,"meta": NonNullable<Json>,"resolved_at": string | null,"severity": string,"tenant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "at"?: string,"count"?: number,"dedupe_key"?: string | null,"id"?: never,"kind": string,"last_at"?: string,"meta"?: NonNullable<Json>,"resolved_at"?: string | null,"severity": string,"tenant_id"?: string | null
                  }
                  Update: {
                    "at"?: string,"count"?: number,"dedupe_key"?: string | null,"id"?: never,"kind"?: string,"last_at"?: string,"meta"?: NonNullable<Json>,"resolved_at"?: string | null,"severity"?: string,"tenant_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"platform_audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_role": string | null,"at": string,"id": number,"ip": string | null,"meta": NonNullable<Json>,"reason": string | null,"tenant_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_role"?: string | null,"at"?: string,"id"?: never,"ip"?: string | null,"meta"?: NonNullable<Json>,"reason"?: string | null,"tenant_id"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_role"?: string | null,"at"?: string,"id"?: never,"ip"?: string | null,"meta"?: NonNullable<Json>,"reason"?: string | null,"tenant_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "active": boolean,"created_at": string,"doctor_id": string | null,"full_name": string | null,"id": string,"role": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"doctor_id"?: string | null,"full_name"?: string | null,"id": string,"role"?: string,"tenant_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"doctor_id"?: string | null,"full_name"?: string | null,"id"?: string,"role"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_doctor_id_fkey"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "profiles_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"patient_login_codes": {
                  Row: {
                    "attempts": number,"code_hash": string,"created_at": string,"expires_at": string,"id": string,"member_id": string,"tenant_id": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "attempts"?: number,"code_hash": string,"created_at"?: string,"expires_at": string,"id"?: string,"member_id": string,"tenant_id"?: string,"used_at"?: string | null
                  }
                  Update: {
                    "attempts"?: number,"code_hash"?: string,"created_at"?: string,"expires_at"?: string,"id"?: string,"member_id"?: string,"tenant_id"?: string,"used_at"?: string | null
                  }
                  Relationships: []
                },"patient_order_items": {
                  Row: {
                    "id": string,"order_id": string,"quantity": number,"strain_id": string | null,"strain_name": string,"tenant_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"order_id": string,"quantity": number,"strain_id"?: string | null,"strain_name": string,"tenant_id"?: string,"unit_price": number
                  }
                  Update: {
                    "id"?: string,"order_id"?: string,"quantity"?: number,"strain_id"?: string | null,"strain_name"?: string,"tenant_id"?: string,"unit_price"?: number
                  }
                  Relationships: []
                },"patient_orders": {
                  Row: {
                    "created_at": string,"id": string,"member_id": string,"order_number": number,"proof_check": Json | null,"proof_file": string | null,"proof_name": string | null,"reject_reason": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"submitted_at": string | null,"tenant_id": string,"total": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"member_id": string,"order_number": number,"proof_check"?: Json | null,"proof_file"?: string | null,"proof_name"?: string | null,"reject_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"submitted_at"?: string | null,"tenant_id"?: string,"total"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"member_id"?: string,"order_number"?: number,"proof_check"?: Json | null,"proof_file"?: string | null,"proof_name"?: string | null,"reject_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"submitted_at"?: string | null,"tenant_id"?: string,"total"?: number
                  }
                  Relationships: []
                },"public_submissions": {
                  Row: {
                    "created_at": string,"id": string,"identity_hash": string | null,"ip_hash": string | null,"kind": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"identity_hash"?: string | null,"ip_hash"?: string | null,"kind": string,"tenant_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"identity_hash"?: string | null,"ip_hash"?: string | null,"kind"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_submissions_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"purchase_items": {
                  Row: {
                    "id": string,"purchase_id": string,"quantity": number,"supply_id": string,"tenant_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"purchase_id": string,"quantity": number,"supply_id": string,"tenant_id"?: string,"unit_price": number
                  }
                  Update: {
                    "id"?: string,"purchase_id"?: string,"quantity"?: number,"supply_id"?: string,"tenant_id"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_items_purchase_id_fkey"
      columns: ["tenant_id","purchase_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchase_items_supply_id_fkey"
      columns: ["tenant_id","supply_id"]
isOneToOne: false
      referencedRelation: "supplies"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchase_items_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"purchases": {
                  Row: {
                    "account_id": string,"created_at": string,"created_by": string | null,"id": string,"movement_id": string,"notes": string | null,"purchased_on": string,"receipt_path": string | null,"supplier_id": string | null,"tenant_id": string,"total": number
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"movement_id": string,"notes"?: string | null,"purchased_on"?: string,"receipt_path"?: string | null,"supplier_id"?: string | null,"tenant_id"?: string,"total": number
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"movement_id"?: string,"notes"?: string | null,"purchased_on"?: string,"receipt_path"?: string | null,"supplier_id"?: string | null,"tenant_id"?: string,"total"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchases_account_id_fkey"
      columns: ["tenant_id","account_id"]
isOneToOne: false
      referencedRelation: "finance_accounts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchases_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchases_movement_id_fkey"
      columns: ["tenant_id","movement_id"]
isOneToOne: false
      referencedRelation: "finance_movements"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchases_supplier_id_fkey"
      columns: ["tenant_id","supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "purchases_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"reprocann_cases": {
                  Row: {
                    "appointment_id": string | null,"approved_at": string | null,"codigo_vinculacion": string | null,"contact_id": string,"created_at": string,"created_by": string | null,"credential_url": string | null,"doctor_id": string | null,"expires_at": string | null,"id": string,"member_id": string | null,"notes": string | null,"rejection_reason": string | null,"status": string,"submitted_at": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id"?: string | null,"approved_at"?: string | null,"codigo_vinculacion"?: string | null,"contact_id": string,"created_at"?: string,"created_by"?: string | null,"credential_url"?: string | null,"doctor_id"?: string | null,"expires_at"?: string | null,"id"?: string,"member_id"?: string | null,"notes"?: string | null,"rejection_reason"?: string | null,"status"?: string,"submitted_at"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "appointment_id"?: string | null,"approved_at"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"credential_url"?: string | null,"doctor_id"?: string | null,"expires_at"?: string | null,"id"?: string,"member_id"?: string | null,"notes"?: string | null,"rejection_reason"?: string | null,"status"?: string,"submitted_at"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reprocann_cases_appointment_id_fkey"
      columns: ["tenant_id","appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "reprocann_cases_contact_id_fkey"
      columns: ["tenant_id","contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "reprocann_cases_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "reprocann_cases_doctor_id_fkey"
      columns: ["tenant_id","doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "reprocann_cases_member_id_fkey"
      columns: ["tenant_id","member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "reprocann_cases_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"note": string | null,"occurred_on": string,"purchase_id": string | null,"quantity": number,"reason": string,"supply_id": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"occurred_on"?: string,"purchase_id"?: string | null,"quantity": number,"reason": string,"supply_id": string,"tenant_id"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"occurred_on"?: string,"purchase_id"?: string | null,"quantity"?: number,"reason"?: string,"supply_id"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_created_by_fkey"
      columns: ["tenant_id","created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "stock_movements_purchase_id_fkey"
      columns: ["tenant_id","purchase_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "stock_movements_supply_id_fkey"
      columns: ["tenant_id","supply_id"]
isOneToOne: false
      referencedRelation: "supplies"
      referencedColumns: ["tenant_id","id"]
    },{
      foreignKeyName: "stock_movements_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"strains": {
                  Row: {
                    "cbd_pct": number | null,"cbd_pct_max": number | null,"created_at": string,"description": string | null,"effects": (string)[],"flavors": (string)[],"id": string,"image_url": string | null,"images": (string)[],"lineage": string | null,"name": string,"desde_plan": number | null,"price_per_gram": number | null,"profile": Json | null,"published": boolean,"slug": string,"sort_order": number,"tenant_id": string,"terpenes": (string)[],"thc_pct": number | null,"thc_pct_max": number | null,"type": string,"unavailable": boolean,"updated_at": string,"uses": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "cbd_pct"?: number | null,"cbd_pct_max"?: number | null,"created_at"?: string,"description"?: string | null,"effects"?: (string)[],"flavors"?: (string)[],"id"?: string,"image_url"?: string | null,"images"?: (string)[],"lineage"?: string | null,"name": string,"desde_plan"?: number | null,"price_per_gram"?: number | null,"profile"?: Json | null,"published"?: boolean,"slug": string,"sort_order"?: number,"tenant_id"?: string,"terpenes"?: (string)[],"thc_pct"?: number | null,"thc_pct_max"?: number | null,"type": string,"unavailable"?: boolean,"updated_at"?: string,"uses"?: (string)[]
                  }
                  Update: {
                    "cbd_pct"?: number | null,"cbd_pct_max"?: number | null,"created_at"?: string,"description"?: string | null,"effects"?: (string)[],"flavors"?: (string)[],"id"?: string,"image_url"?: string | null,"images"?: (string)[],"lineage"?: string | null,"name"?: string,"desde_plan"?: number | null,"price_per_gram"?: number | null,"profile"?: Json | null,"published"?: boolean,"slug"?: string,"sort_order"?: number,"tenant_id"?: string,"terpenes"?: (string)[],"thc_pct"?: number | null,"thc_pct_max"?: number | null,"type"?: string,"unavailable"?: boolean,"updated_at"?: string,"uses"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "strains_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"suppliers": {
                  Row: {
                    "active": boolean,"contact": string | null,"created_at": string,"id": string,"name": string,"notes": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"id"?: string,"name": string,"notes"?: string | null,"tenant_id"?: string
                  }
                  Update: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"notes"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "suppliers_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"supplies": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"name": string,"stock_min": number,"tenant_id": string,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name": string,"stock_min"?: number,"tenant_id"?: string,"unit": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"stock_min"?: number,"tenant_id"?: string,"unit"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "supplies_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"support_access_grants": {
                  Row: {
                    "admin_id": string,"expires_at": string,"granted_at": string,"id": string,"reason": string,"revoked_at": string | null,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "admin_id": string,"expires_at": string,"granted_at"?: string,"id"?: string,"reason": string,"revoked_at"?: string | null,"tenant_id": string
                  }
                  Update: {
                    "admin_id"?: string,"expires_at"?: string,"granted_at"?: string,"id"?: string,"reason"?: string,"revoked_at"?: string | null,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_access_grants_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"support_access_settings": {
                  Row: {
                    "enabled": boolean,"tenant_id": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "enabled"?: boolean,"tenant_id": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "enabled"?: boolean,"tenant_id"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "support_access_settings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_branding": {
                  Row: {
                    "color_accent": string | null,"color_ink": string | null,"color_line": string | null,"color_mist": string | null,"color_muted": string | null,"color_night": string | null,"color_on_night": string | null,"color_on_night_dim": string | null,"color_primary": string | null,"color_primary_dark": string | null,"color_tint": string | null,"display_name": string | null,"favicon_path": string | null,"logo_mark_path": string | null,"logo_wordmark_path": string | null,"og_image_path": string | null,"tagline": string | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "color_accent"?: string | null,"color_ink"?: string | null,"color_line"?: string | null,"color_mist"?: string | null,"color_muted"?: string | null,"color_night"?: string | null,"color_on_night"?: string | null,"color_on_night_dim"?: string | null,"color_primary"?: string | null,"color_primary_dark"?: string | null,"color_tint"?: string | null,"display_name"?: string | null,"favicon_path"?: string | null,"logo_mark_path"?: string | null,"logo_wordmark_path"?: string | null,"og_image_path"?: string | null,"tagline"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Update: {
                    "color_accent"?: string | null,"color_ink"?: string | null,"color_line"?: string | null,"color_mist"?: string | null,"color_muted"?: string | null,"color_night"?: string | null,"color_on_night"?: string | null,"color_on_night_dim"?: string | null,"color_primary"?: string | null,"color_primary_dark"?: string | null,"color_tint"?: string | null,"display_name"?: string | null,"favicon_path"?: string | null,"logo_mark_path"?: string | null,"logo_wordmark_path"?: string | null,"og_image_path"?: string | null,"tagline"?: string | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_branding_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_counters": {
                  Row: {
                    "key": string,"tenant_id": string,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"tenant_id": string,"value"?: number
                  }
                  Update: {
                    "key"?: string,"tenant_id"?: string,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_counters_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_domains": {
                  Row: {
                    "dns_records": NonNullable<Json>,"hostname": string,"id": string,"is_primary": boolean,"kind": string,"last_checked_at": string | null,"status": string,"tenant_id": string,"updated_at": string,"verified_at": string | null,"verify_token_hash": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "dns_records"?: NonNullable<Json>,"hostname": string,"id"?: string,"is_primary"?: boolean,"kind": string,"last_checked_at"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"verified_at"?: string | null,"verify_token_hash"?: string | null
                  }
                  Update: {
                    "dns_records"?: NonNullable<Json>,"hostname"?: string,"id"?: string,"is_primary"?: boolean,"kind"?: string,"last_checked_at"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"verified_at"?: string | null,"verify_token_hash"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_domains_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_integrations": {
                  Row: {
                    "created_at": string,"id": string,"key_version": number | null,"last_error_at": string | null,"last_inactivity_run_at": string | null,"last_ok_at": string | null,"last_polled_at": string | null,"provider": string,"public_identifiers": NonNullable<Json>,"secrets_encrypted": string | null,"status": string,"tenant_id": string,"updated_at": string,"webhook_key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"key_version"?: number | null,"last_error_at"?: string | null,"last_inactivity_run_at"?: string | null,"last_ok_at"?: string | null,"last_polled_at"?: string | null,"provider": string,"public_identifiers"?: NonNullable<Json>,"secrets_encrypted"?: string | null,"status"?: string,"tenant_id": string,"updated_at"?: string,"webhook_key"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"key_version"?: number | null,"last_error_at"?: string | null,"last_inactivity_run_at"?: string | null,"last_ok_at"?: string | null,"last_polled_at"?: string | null,"provider"?: string,"public_identifiers"?: NonNullable<Json>,"secrets_encrypted"?: string | null,"status"?: string,"tenant_id"?: string,"updated_at"?: string,"webhook_key"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_integrations_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_limits": {
                  Row: {
                    "hard_block": boolean,"members_max": number | null,"messages_month": number | null,"nlu_month": number | null,"staff_max": number | null,"storage_mb": number | null,"tenant_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "hard_block"?: boolean,"members_max"?: number | null,"messages_month"?: number | null,"nlu_month"?: number | null,"staff_max"?: number | null,"storage_mb"?: number | null,"tenant_id": string,"updated_at"?: string
                  }
                  Update: {
                    "hard_block"?: boolean,"members_max"?: number | null,"messages_month"?: number | null,"nlu_month"?: number | null,"staff_max"?: number | null,"storage_mb"?: number | null,"tenant_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_limits_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: true
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_slug_redirects": {
                  Row: {
                    "created_at": string,"old_slug": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"old_slug": string,"tenant_id": string
                  }
                  Update: {
                    "created_at"?: string,"old_slug"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_slug_redirects_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_usage_daily": {
                  Row: {
                    "day": string,"metric": string,"tenant_id": string,"value": number
                  }
                  ComputedFields: never
                  Insert: {
                    "day": string,"metric": string,"tenant_id": string,"value"?: number
                  }
                  Update: {
                    "day"?: string,"metric"?: string,"tenant_id"?: string,"value"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_usage_daily_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenant_users": {
                  Row: {
                    "alias_email": string,"auth_user_id": string,"created_at": string,"disabled_at": string | null,"login_email": string,"tenant_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alias_email": string,"auth_user_id": string,"created_at"?: string,"disabled_at"?: string | null,"login_email": string,"tenant_id"?: string
                  }
                  Update: {
                    "alias_email"?: string,"auth_user_id"?: string,"created_at"?: string,"disabled_at"?: string | null,"login_email"?: string,"tenant_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenant_users_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "tenants"
      referencedColumns: ["id"]
    }
                  ]
                },"tenants": {
                  Row: {
                    "cancelled_at": string | null,"created_at": string,"cuit": string | null,"id": string,"legal_name": string | null,"name": string,"plan_id": string | null,"purge_after": string | null,"purged_at": string | null,"slug": string,"status": string,"status_reason": string | null,"suspended_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cancelled_at"?: string | null,"created_at"?: string,"cuit"?: string | null,"id"?: string,"legal_name"?: string | null,"name": string,"plan_id"?: string | null,"purge_after"?: string | null,"purged_at"?: string | null,"slug": string,"status"?: string,"status_reason"?: string | null,"suspended_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "cancelled_at"?: string | null,"created_at"?: string,"cuit"?: string | null,"id"?: string,"legal_name"?: string | null,"name"?: string,"plan_id"?: string | null,"purge_after"?: string | null,"purged_at"?: string | null,"slug"?: string,"status"?: string,"status_reason"?: string | null,"suspended_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tenants_plan_id_fkey"
      columns: ["plan_id"]
isOneToOne: false
      referencedRelation: "plans"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "finance_account_balances": {
                  Row: {
                    "balance": number | null,"id": string,"kind": string,"name": string,"opening_balance": number
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"supply_stock": {
                  Row: {
                    "active": boolean,"id": string,"low": boolean | null,"name": string,"stock": number | null,"stock_min": number,"unit": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "advance_case":
{ Args: { "p_approved_at": string,"p_case_id": string,"p_events": Json,"p_expires_at": string,"p_from_status": string,"p_new_status": string,"p_omit_pending": boolean }; Returns: undefined
                           },
"backfill_users_tenant":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"can_clinical":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_finance":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_front_office":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"claim_access":
{ Args: { "p_code_hash": string,"p_code_last4": string,"p_first": string,"p_ip_hash": string,"p_last": string,"p_tenant": string,"p_token_hash": string }; Returns: {
              "result": string,"seq": number
            }[]
                           },
"create_case":
{ Args: { "p_case": Json,"p_event": Json }; Returns: string
                           },
"current_app_role":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"current_tenant_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"finance_account_balances":
{ Args: Record<PropertyKey, never>; Returns: {
              "account_id": string,"balance": number
            }[]
                           },
"finance_register_member_alta":
{ Args: { "p_account": string,"p_amount": number,"p_member_id": string,"p_note": string,"p_paid_on": string }; Returns: string
                           },
"finance_register_member_payment":
{ Args: { "p_account": string,"p_amount": number,"p_member_id": string,"p_note": string,"p_paid_on": string,"p_period": string }; Returns: string
                           },
"finance_register_purchase":
{ Args: { "p_account": string,"p_items": Json,"p_notes": string,"p_purchased_on": string,"p_receipt_path": string,"p_supplier": string }; Returns: string
                           },
"finance_transfer":
{ Args: { "p_amount": number,"p_description": string,"p_from": string,"p_occurred_on": string,"p_to": string }; Returns: string
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_my_patient":
{ Args: { "p_contact": string }; Returns: boolean
                           },
"is_reserved_slug":
{ Args: { "p": string }; Returns: boolean
                           },
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"lead_drawer":
{ Args: { "p_lead_id": string }; Returns: Json
                           },
"login_throttle_hit":
{ Args: { "p_email": string,"p_ip": unknown,"p_tenant": string }; Returns: string
                           },
"login_throttle_locked_until":
{ Args: { "p_email": string,"p_ip": unknown,"p_tenant": string }; Returns: string
                           },
"mfa_throttle_hit":
{ Args: { "p_ip": unknown,"p_user": string }; Returns: string
                           },
"mfa_throttle_locked_until":
{ Args: { "p_ip": unknown,"p_user": string }; Returns: string
                           },
"my_doctor_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"next_tenant_counter":
{ Args: { "p_key": string }; Returns: number
                           },
"onboarding_days":
{ Args: { "p_step": string,"p_tenant": string }; Returns: number
                           },
"purge_tenant_rows":
{ Args: { "p_tenant": string }; Returns: Json
                           },
"quota_usage":
{ Args: { "p_tenant": string }; Returns: {
              "members": number,"staff": number,"storage_bytes": number
            }[]
                           },
"raise_platform_alert":
{ Args: { "p_dedupe": string,"p_kind": string,"p_meta": Json,"p_severity": string,"p_tenant": string }; Returns: undefined
                           },
"requeue_reminders":
{ Args: { "p_case_id": string,"p_events": Json }; Returns: undefined
                           },
"set_primary_domain":
{ Args: { "p_domain_id": string }; Returns: undefined
                           },
"set_tenant_status":
{ Args: { "p_reason": string,"p_retention_days"?: number,"p_tenant": string,"p_to": string }; Returns: undefined
                           },
"tenant_is_active":
{ Args: { "p_tenant": string }; Returns: boolean
                           },
"tenant_user_for_login":
{ Args: { "p_email": string,"p_tenant": string }; Returns: string
                           },
"usage_bump":
{ Args: { "p_metric": string,"p_n"?: number,"p_tenant": string }; Returns: {
              "hard_block": boolean,"month_limit": number,"month_total": number
            }[]
                           },
"valid_app_tenant":
{ Args: { "p_meta": Json }; Returns: string
                           }
          }
          Enums: {
            [_ in never]: never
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
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
