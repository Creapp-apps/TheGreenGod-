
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
            "appointments": {
                  Row: {
                    "contact_id": string,"created_at": string,"created_by": string | null,"doctor_id": string,"ends_at": string,"fee_amount": number | null,"id": string,"lead_id": string | null,"meeting_url": string | null,"member_id": string | null,"notes": string | null,"origin": string,"starts_at": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "contact_id": string,"created_at"?: string,"created_by"?: string | null,"doctor_id": string,"ends_at": string,"fee_amount"?: number | null,"id"?: string,"lead_id"?: string | null,"meeting_url"?: string | null,"member_id"?: string | null,"notes"?: string | null,"origin"?: string,"starts_at": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"doctor_id"?: string,"ends_at"?: string,"fee_amount"?: number | null,"id"?: string,"lead_id"?: string | null,"meeting_url"?: string | null,"member_id"?: string | null,"notes"?: string | null,"origin"?: string,"starts_at"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "appointments_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "appointments_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"asociacion_borradores": {
                  Row: {
                    "conversation_id": string,"created_at": string,"data": NonNullable<Json>,"expires_at": string | null,"id": string,"links_issued": number,"links_window_start": string | null,"token_hash": string | null,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string,"data"?: NonNullable<Json>,"expires_at"?: string | null,"id"?: string,"links_issued"?: number,"links_window_start"?: string | null,"token_hash"?: string | null,"used_at"?: string | null
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string,"data"?: NonNullable<Json>,"expires_at"?: string | null,"id"?: string,"links_issued"?: number,"links_window_start"?: string | null,"token_hash"?: string | null,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "asociacion_borradores_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: true
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"business_settings": {
                  Row: {
                    "key": string,"updated_at": string,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"updated_at"?: string,"value": NonNullable<Json>
                  }
                  Update: {
                    "key"?: string,"updated_at"?: string,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"case_events": {
                  Row: {
                    "case_id": string,"channel": string | null,"created_at": string,"from_status": string | null,"id": string,"message": string | null,"scheduled_for": string | null,"status": string,"to_status": string | null,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "case_id": string,"channel"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"message"?: string | null,"scheduled_for"?: string | null,"status"?: string,"to_status"?: string | null,"type": string
                  }
                  Update: {
                    "case_id"?: string,"channel"?: string | null,"created_at"?: string,"from_status"?: string | null,"id"?: string,"message"?: string | null,"scheduled_for"?: string | null,"status"?: string,"to_status"?: string | null,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "case_events_case_id_fkey"
      columns: ["case_id"]
isOneToOne: false
      referencedRelation: "reprocann_cases"
      referencedColumns: ["id"]
    }
                  ]
                },"consents": {
                  Row: {
                    "accepted_at": string,"contact_id": string | null,"id": string,"kind": string,"text_version": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"contact_id"?: string | null,"id"?: string,"kind": string,"text_version"?: string | null
                  }
                  Update: {
                    "accepted_at"?: string,"contact_id"?: string | null,"id"?: string,"kind"?: string,"text_version"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "consents_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    }
                  ]
                },"contacts": {
                  Row: {
                    "created_at": string,"display_name": string | null,"email": string | null,"id": string,"phone": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id"?: string,"phone"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"display_name"?: string | null,"email"?: string | null,"id"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"conversations": {
                  Row: {
                    "assigned_to": string | null,"bot_active": boolean,"bot_nudged_at": string | null,"bot_state": string | null,"bot_waiting_since": string | null,"channel": string,"contact_handle": string | null,"contact_id": string | null,"contact_name": string | null,"created_at": string,"external_id": string,"handled_by": string,"id": string,"last_inbound_at": string | null,"last_message_at": string | null,"last_message_preview": string | null,"lead_id": string | null,"unread": number
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"bot_active"?: boolean,"bot_nudged_at"?: string | null,"bot_state"?: string | null,"bot_waiting_since"?: string | null,"channel": string,"contact_handle"?: string | null,"contact_id"?: string | null,"contact_name"?: string | null,"created_at"?: string,"external_id": string,"handled_by"?: string,"id"?: string,"last_inbound_at"?: string | null,"last_message_at"?: string | null,"last_message_preview"?: string | null,"lead_id"?: string | null,"unread"?: number
                  }
                  Update: {
                    "assigned_to"?: string | null,"bot_active"?: boolean,"bot_nudged_at"?: string | null,"bot_state"?: string | null,"bot_waiting_since"?: string | null,"channel"?: string,"contact_handle"?: string | null,"contact_id"?: string | null,"contact_name"?: string | null,"created_at"?: string,"external_id"?: string,"handled_by"?: string,"id"?: string,"last_inbound_at"?: string | null,"last_message_at"?: string | null,"last_message_preview"?: string | null,"lead_id"?: string | null,"unread"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversations_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversations_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"dispensations": {
                  Row: {
                    "created_at": string,"dispensed_at": string,"dispensed_by": string | null,"id": string,"member_dni": string,"member_id": string,"member_name": string,"notes": string | null,"product": string,"quantity": number,"strain_id": string | null,"strain_name": string,"ticket_number": number,"unit": string,"void_reason": string | null,"voided_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dispensed_at"?: string,"dispensed_by"?: string | null,"id"?: string,"member_dni": string,"member_id": string,"member_name": string,"notes"?: string | null,"product"?: string,"quantity": number,"strain_id"?: string | null,"strain_name": string,"ticket_number"?: number,"unit"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"dispensed_at"?: string,"dispensed_by"?: string | null,"id"?: string,"member_dni"?: string,"member_id"?: string,"member_name"?: string,"notes"?: string | null,"product"?: string,"quantity"?: number,"strain_id"?: string | null,"strain_name"?: string,"ticket_number"?: number,"unit"?: string,"void_reason"?: string | null,"voided_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "dispensations_dispensed_by_fkey"
      columns: ["dispensed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dispensations_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dispensations_strain_id_fkey"
      columns: ["strain_id"]
isOneToOne: false
      referencedRelation: "strains"
      referencedColumns: ["id"]
    }
                  ]
                },"doctor_availability": {
                  Row: {
                    "active": boolean,"doctor_id": string,"end_time": string,"id": string,"slot_minutes": number,"start_time": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"doctor_id": string,"end_time": string,"id"?: string,"slot_minutes"?: number,"start_time": string,"weekday": number
                  }
                  Update: {
                    "active"?: boolean,"doctor_id"?: string,"end_time"?: string,"id"?: string,"slot_minutes"?: number,"start_time"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "doctor_availability_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["id"]
    }
                  ]
                },"doctor_time_off": {
                  Row: {
                    "date": string,"doctor_id": string,"end_time": string | null,"id": string,"reason": string | null,"start_time": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "date": string,"doctor_id": string,"end_time"?: string | null,"id"?: string,"reason"?: string | null,"start_time"?: string | null
                  }
                  Update: {
                    "date"?: string,"doctor_id"?: string,"end_time"?: string | null,"id"?: string,"reason"?: string | null,"start_time"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "doctor_time_off_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["id"]
    }
                  ]
                },"doctors": {
                  Row: {
                    "active": boolean,"avatar_url": string | null,"created_at": string,"especialidad": string | null,"fee_amount": number | null,"full_name": string,"id": string,"matricula": string | null,"notes": string | null,"refeps": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"avatar_url"?: string | null,"created_at"?: string,"especialidad"?: string | null,"fee_amount"?: number | null,"full_name": string,"id"?: string,"matricula"?: string | null,"notes"?: string | null,"refeps"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "active"?: boolean,"avatar_url"?: string | null,"created_at"?: string,"especialidad"?: string | null,"fee_amount"?: number | null,"full_name"?: string,"id"?: string,"matricula"?: string | null,"notes"?: string | null,"refeps"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"finance_accounts": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"name": string,"opening_balance": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"name": string,"opening_balance"?: number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"opening_balance"?: number
                  }
                  Relationships: [
                    
                  ]
                },"finance_categories": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"kind": string,"name": string,"system": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"kind": string,"name": string,"system"?: boolean
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"system"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"finance_movements": {
                  Row: {
                    "account_id": string,"amount": number,"category_id": string | null,"created_at": string,"created_by": string | null,"description": string | null,"id": string,"kind": string,"member_id": string | null,"occurred_on": string,"transfer_group_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"amount": number,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind": string,"member_id"?: string | null,"occurred_on"?: string,"transfer_group_id"?: string | null
                  }
                  Update: {
                    "account_id"?: string,"amount"?: number,"category_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string | null,"id"?: string,"kind"?: string,"member_id"?: string | null,"occurred_on"?: string,"transfer_group_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "finance_movements_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "finance_account_balances"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_movements_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "finance_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_movements_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "finance_categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_movements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "finance_movements_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_events": {
                  Row: {
                    "actor_id": string | null,"created_at": string,"data": Json | null,"id": string,"kind": string,"lead_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"kind": string,"lead_id": string
                  }
                  Update: {
                    "actor_id"?: string | null,"created_at"?: string,"data"?: Json | null,"id"?: string,"kind"?: string,"lead_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_events_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "assigned_to": string | null,"channel_source": string | null,"classification": string | null,"codigo_vinculacion": string | null,"contact_id": string | null,"converted_member_id": string | null,"created_at": string,"diagnostico": string | null,"dj_firma": string | null,"dj_firmada_at": string | null,"dj_hash": string | null,"dj_texto": string | null,"dj_version": string | null,"dni": string | null,"domicilio": string | null,"edad": number | null,"id": string,"localidad": string | null,"medico_matricula": string | null,"medico_tratante": string | null,"notes": string | null,"numero_tramite": string | null,"provincia": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"channel_source"?: string | null,"classification"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string | null,"converted_member_id"?: string | null,"created_at"?: string,"diagnostico"?: string | null,"dj_firma"?: string | null,"dj_firmada_at"?: string | null,"dj_hash"?: string | null,"dj_texto"?: string | null,"dj_version"?: string | null,"dni"?: string | null,"domicilio"?: string | null,"edad"?: number | null,"id"?: string,"localidad"?: string | null,"medico_matricula"?: string | null,"medico_tratante"?: string | null,"notes"?: string | null,"numero_tramite"?: string | null,"provincia"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "assigned_to"?: string | null,"channel_source"?: string | null,"classification"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string | null,"converted_member_id"?: string | null,"created_at"?: string,"diagnostico"?: string | null,"dj_firma"?: string | null,"dj_firmada_at"?: string | null,"dj_hash"?: string | null,"dj_texto"?: string | null,"dj_version"?: string | null,"dni"?: string | null,"domicilio"?: string | null,"edad"?: number | null,"id"?: string,"localidad"?: string | null,"medico_matricula"?: string | null,"medico_tratante"?: string | null,"notes"?: string | null,"numero_tramite"?: string | null,"provincia"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_converted_member_id_fkey"
      columns: ["converted_member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"member_payments": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"member_id": string,"movement_id": string,"paid_on": string,"period": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"member_id": string,"movement_id": string,"paid_on"?: string,"period": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"member_id"?: string,"movement_id"?: string,"paid_on"?: string,"period"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_payments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "member_payments_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "member_payments_movement_id_fkey"
      columns: ["movement_id"]
isOneToOne: true
      referencedRelation: "finance_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"members": {
                  Row: {
                    "address": string | null,"birth_date": string | null,"contact_id": string,"created_at": string,"cultivation_active": boolean,"dni": string,"fee_amount": number | null,"fee_period": string | null,"first_name": string,"id": string,"joined_at": string,"last_name": string,"last_payment_at": string | null,"next_due_date": string | null,"notes": string | null,"origin": string,"province": string | null,"source_lead_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"birth_date"?: string | null,"contact_id": string,"created_at"?: string,"cultivation_active"?: boolean,"dni": string,"fee_amount"?: number | null,"fee_period"?: string | null,"first_name": string,"id"?: string,"joined_at"?: string,"last_name": string,"last_payment_at"?: string | null,"next_due_date"?: string | null,"notes"?: string | null,"origin": string,"province"?: string | null,"source_lead_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"birth_date"?: string | null,"contact_id"?: string,"created_at"?: string,"cultivation_active"?: boolean,"dni"?: string,"fee_amount"?: number | null,"fee_period"?: string | null,"first_name"?: string,"id"?: string,"joined_at"?: string,"last_name"?: string,"last_payment_at"?: string | null,"next_due_date"?: string | null,"notes"?: string | null,"origin"?: string,"province"?: string | null,"source_lead_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "members_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: true
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "members_source_lead_id_fkey"
      columns: ["source_lead_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id"]
    }
                  ]
                },"messages": {
                  Row: {
                    "conversation_id": string,"created_at": string,"direction": string,"external_id": string | null,"id": string,"media_type": string | null,"media_url": string | null,"status": string | null,"text": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conversation_id": string,"created_at"?: string,"direction": string,"external_id"?: string | null,"id"?: string,"media_type"?: string | null,"media_url"?: string | null,"status"?: string | null,"text"?: string | null
                  }
                  Update: {
                    "conversation_id"?: string,"created_at"?: string,"direction"?: string,"external_id"?: string | null,"id"?: string,"media_type"?: string | null,"media_url"?: string | null,"status"?: string | null,"text"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "messages_conversation_id_fkey"
      columns: ["conversation_id"]
isOneToOne: false
      referencedRelation: "conversations"
      referencedColumns: ["id"]
    }
                  ]
                },"org_documents": {
                  Row: {
                    "doc_key": string,"file_name": string,"file_path": string,"id": string,"mime": string,"size_bytes": number,"uploaded_at": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "doc_key": string,"file_name": string,"file_path": string,"id"?: string,"mime": string,"size_bytes": number,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "doc_key"?: string,"file_name"?: string,"file_path"?: string,"id"?: string,"mime"?: string,"size_bytes"?: number,"uploaded_at"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "active": boolean,"created_at": string,"doctor_id": string | null,"full_name": string | null,"id": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"doctor_id"?: string | null,"full_name"?: string | null,"id": string,"role"?: string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"doctor_id"?: string | null,"full_name"?: string | null,"id"?: string,"role"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: true
      referencedRelation: "doctors"
      referencedColumns: ["id"]
    }
                  ]
                },"public_submissions": {
                  Row: {
                    "created_at": string,"id": string,"identity_hash": string | null,"ip_hash": string | null,"kind": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"identity_hash"?: string | null,"ip_hash"?: string | null,"kind": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"identity_hash"?: string | null,"ip_hash"?: string | null,"kind"?: string
                  }
                  Relationships: [
                    
                  ]
                },"purchase_items": {
                  Row: {
                    "id": string,"purchase_id": string,"quantity": number,"supply_id": string,"unit_price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: string,"purchase_id": string,"quantity": number,"supply_id": string,"unit_price": number
                  }
                  Update: {
                    "id"?: string,"purchase_id"?: string,"quantity"?: number,"supply_id"?: string,"unit_price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchase_items_purchase_id_fkey"
      columns: ["purchase_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_items_supply_id_fkey"
      columns: ["supply_id"]
isOneToOne: false
      referencedRelation: "supplies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchase_items_supply_id_fkey"
      columns: ["supply_id"]
isOneToOne: false
      referencedRelation: "supply_stock"
      referencedColumns: ["id"]
    }
                  ]
                },"purchases": {
                  Row: {
                    "account_id": string,"created_at": string,"created_by": string | null,"id": string,"movement_id": string,"notes": string | null,"purchased_on": string,"receipt_path": string | null,"supplier_id": string | null,"total": number
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"movement_id": string,"notes"?: string | null,"purchased_on"?: string,"receipt_path"?: string | null,"supplier_id"?: string | null,"total": number
                  }
                  Update: {
                    "account_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"movement_id"?: string,"notes"?: string | null,"purchased_on"?: string,"receipt_path"?: string | null,"supplier_id"?: string | null,"total"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchases_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "finance_account_balances"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchases_account_id_fkey"
      columns: ["account_id"]
isOneToOne: false
      referencedRelation: "finance_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchases_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchases_movement_id_fkey"
      columns: ["movement_id"]
isOneToOne: true
      referencedRelation: "finance_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "purchases_supplier_id_fkey"
      columns: ["supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["id"]
    }
                  ]
                },"reprocann_cases": {
                  Row: {
                    "appointment_id": string | null,"approved_at": string | null,"codigo_vinculacion": string | null,"contact_id": string,"created_at": string,"created_by": string | null,"credential_url": string | null,"doctor_id": string | null,"expires_at": string | null,"id": string,"member_id": string | null,"notes": string | null,"rejection_reason": string | null,"status": string,"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appointment_id"?: string | null,"approved_at"?: string | null,"codigo_vinculacion"?: string | null,"contact_id": string,"created_at"?: string,"created_by"?: string | null,"credential_url"?: string | null,"doctor_id"?: string | null,"expires_at"?: string | null,"id"?: string,"member_id"?: string | null,"notes"?: string | null,"rejection_reason"?: string | null,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "appointment_id"?: string | null,"approved_at"?: string | null,"codigo_vinculacion"?: string | null,"contact_id"?: string,"created_at"?: string,"created_by"?: string | null,"credential_url"?: string | null,"doctor_id"?: string | null,"expires_at"?: string | null,"id"?: string,"member_id"?: string | null,"notes"?: string | null,"rejection_reason"?: string | null,"status"?: string,"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reprocann_cases_appointment_id_fkey"
      columns: ["appointment_id"]
isOneToOne: false
      referencedRelation: "appointments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reprocann_cases_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reprocann_cases_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reprocann_cases_doctor_id_fkey"
      columns: ["doctor_id"]
isOneToOne: false
      referencedRelation: "doctors"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reprocann_cases_member_id_fkey"
      columns: ["member_id"]
isOneToOne: false
      referencedRelation: "members"
      referencedColumns: ["id"]
    }
                  ]
                },"stock_movements": {
                  Row: {
                    "created_at": string,"created_by": string | null,"id": string,"note": string | null,"occurred_on": string,"purchase_id": string | null,"quantity": number,"reason": string,"supply_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"occurred_on"?: string,"purchase_id"?: string | null,"quantity": number,"reason": string,"supply_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"id"?: string,"note"?: string | null,"occurred_on"?: string,"purchase_id"?: string | null,"quantity"?: number,"reason"?: string,"supply_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stock_movements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_purchase_id_fkey"
      columns: ["purchase_id"]
isOneToOne: false
      referencedRelation: "purchases"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_supply_id_fkey"
      columns: ["supply_id"]
isOneToOne: false
      referencedRelation: "supplies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stock_movements_supply_id_fkey"
      columns: ["supply_id"]
isOneToOne: false
      referencedRelation: "supply_stock"
      referencedColumns: ["id"]
    }
                  ]
                },"strains": {
                  Row: {
                    "cbd_pct": number | null,"created_at": string,"description": string | null,"effects": (string)[],"flavors": (string)[],"id": string,"image_url": string | null,"lineage": string | null,"name": string,"published": boolean,"slug": string,"sort_order": number,"terpenes": (string)[],"thc_pct": number | null,"type": string,"updated_at": string,"uses": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "cbd_pct"?: number | null,"created_at"?: string,"description"?: string | null,"effects"?: (string)[],"flavors"?: (string)[],"id"?: string,"image_url"?: string | null,"lineage"?: string | null,"name": string,"published"?: boolean,"slug": string,"sort_order"?: number,"terpenes"?: (string)[],"thc_pct"?: number | null,"type": string,"updated_at"?: string,"uses"?: (string)[]
                  }
                  Update: {
                    "cbd_pct"?: number | null,"created_at"?: string,"description"?: string | null,"effects"?: (string)[],"flavors"?: (string)[],"id"?: string,"image_url"?: string | null,"lineage"?: string | null,"name"?: string,"published"?: boolean,"slug"?: string,"sort_order"?: number,"terpenes"?: (string)[],"thc_pct"?: number | null,"type"?: string,"updated_at"?: string,"uses"?: (string)[]
                  }
                  Relationships: [
                    
                  ]
                },"suppliers": {
                  Row: {
                    "active": boolean,"contact": string | null,"created_at": string,"id": string,"name": string,"notes": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"id"?: string,"name": string,"notes"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"contact"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"notes"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"supplies": {
                  Row: {
                    "active": boolean,"created_at": string,"id": string,"name": string,"stock_min": number,"unit": string
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name": string,"stock_min"?: number,"unit": string
                  }
                  Update: {
                    "active"?: boolean,"created_at"?: string,"id"?: string,"name"?: string,"stock_min"?: number,"unit"?: string
                  }
                  Relationships: [
                    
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
"can_clinical":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_finance":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"can_front_office":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"create_case":
{ Args: { "p_case": Json,"p_event": Json }; Returns: string
                           },
"current_app_role":
{ Args: Record<PropertyKey, never>; Returns: string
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
"is_staff":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"lead_drawer":
{ Args: { "p_lead_id": string }; Returns: Json
                           },
"my_doctor_id":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"requeue_reminders":
{ Args: { "p_case_id": string,"p_events": Json }; Returns: undefined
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
