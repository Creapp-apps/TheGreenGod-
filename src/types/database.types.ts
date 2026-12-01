export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      appointments: {
        Row: {
          contact_id: string
          created_at: string
          created_by: string | null
          doctor_id: string
          ends_at: string
          fee_amount: number | null
          id: string
          lead_id: string | null
          meeting_url: string | null
          member_id: string | null
          notes: string | null
          origin: string
          starts_at: string
          status: string
          updated_at: string
        }
        Insert: {
          contact_id: string
          created_at?: string
          created_by?: string | null
          doctor_id: string
          ends_at: string
          fee_amount?: number | null
          id?: string
          lead_id?: string | null
          meeting_url?: string | null
          member_id?: string | null
          notes?: string | null
          origin?: string
          starts_at: string
          status?: string
          updated_at?: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          created_by?: string | null
          doctor_id?: string
          ends_at?: string
          fee_amount?: number | null
          id?: string
          lead_id?: string | null
          meeting_url?: string | null
          member_id?: string | null
          notes?: string | null
          origin?: string
          starts_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "appointments_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      asociacion_borradores: {
        Row: {
          conversation_id: string
          created_at: string
          data: Json
          expires_at: string | null
          id: string
          links_issued: number
          links_window_start: string | null
          token_hash: string | null
          used_at: string | null
        }
        Insert: {
          conversation_id: string
          created_at?: string
          data?: Json
          expires_at?: string | null
          id?: string
          links_issued?: number
          links_window_start?: string | null
          token_hash?: string | null
          used_at?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          data?: Json
          expires_at?: string | null
          id?: string
          links_issued?: number
          links_window_start?: string | null
          token_hash?: string | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "asociacion_borradores_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: true
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_settings: {
        Row: {
          key: string
          updated_at: string
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          value?: Json
        }
        Relationships: []
      }
      case_events: {
        Row: {
          case_id: string
          channel: string | null
          created_at: string
          from_status: string | null
          id: string
          message: string | null
          scheduled_for: string | null
          status: string
          to_status: string | null
          type: string
        }
        Insert: {
          case_id: string
          channel?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          message?: string | null
          scheduled_for?: string | null
          status?: string
          to_status?: string | null
          type: string
        }
        Update: {
          case_id?: string
          channel?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          message?: string | null
          scheduled_for?: string | null
          status?: string
          to_status?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "reprocann_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      consents: {
        Row: {
          accepted_at: string
          contact_id: string | null
          id: string
          kind: string
          text_version: string | null
        }
        Insert: {
          accepted_at?: string
          contact_id?: string | null
          id?: string
          kind: string
          text_version?: string | null
        }
        Update: {
          accepted_at?: string
          contact_id?: string | null
          id?: string
          kind?: string
          text_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "consents_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contacts: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          phone: string | null
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          phone?: string | null
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          phone?: string | null
        }
        Relationships: []
      }
      conversations: {
        Row: {
          assigned_to: string | null
          bot_active: boolean
          bot_nudged_at: string | null
          bot_state: string | null
          bot_waiting_since: string | null
          channel: string
          contact_handle: string | null
          contact_id: string | null
          contact_name: string | null
          created_at: string
          external_id: string
          handled_by: string
          id: string
          last_inbound_at: string | null
          last_message_at: string | null
          last_message_preview: string | null
          lead_id: string | null
          unread: number
        }
        Insert: {
          assigned_to?: string | null
          bot_active?: boolean
          bot_nudged_at?: string | null
          bot_state?: string | null
          bot_waiting_since?: string | null
          channel: string
          contact_handle?: string | null
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          external_id: string
          handled_by?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          lead_id?: string | null
          unread?: number
        }
        Update: {
          assigned_to?: string | null
          bot_active?: boolean
          bot_nudged_at?: string | null
          bot_state?: string | null
          bot_waiting_since?: string | null
          channel?: string
          contact_handle?: string | null
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          external_id?: string
          handled_by?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string | null
          last_message_preview?: string | null
          lead_id?: string | null
          unread?: number
        }
        Relationships: [
          {
            foreignKeyName: "conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      doctor_availability: {
        Row: {
          active: boolean
          doctor_id: string
          end_time: string
          id: string
          slot_minutes: number
          start_time: string
          weekday: number
        }
        Insert: {
          active?: boolean
          doctor_id: string
          end_time: string
          id?: string
          slot_minutes?: number
          start_time: string
          weekday: number
        }
        Update: {
          active?: boolean
          doctor_id?: string
          end_time?: string
          id?: string
          slot_minutes?: number
          start_time?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "doctor_availability_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      doctor_time_off: {
        Row: {
          date: string
          doctor_id: string
          end_time: string | null
          id: string
          reason: string | null
          start_time: string | null
        }
        Insert: {
          date: string
          doctor_id: string
          end_time?: string | null
          id?: string
          reason?: string | null
          start_time?: string | null
        }
        Update: {
          date?: string
          doctor_id?: string
          end_time?: string | null
          id?: string
          reason?: string | null
          start_time?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "doctor_time_off_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
        ]
      }
      doctors: {
        Row: {
          active: boolean
          created_at: string
          especialidad: string | null
          fee_amount: number | null
          full_name: string
          id: string
          matricula: string | null
          notes: string | null
          refeps: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          created_at?: string
          especialidad?: string | null
          fee_amount?: number | null
          full_name: string
          id?: string
          matricula?: string | null
          notes?: string | null
          refeps?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          especialidad?: string | null
          fee_amount?: number | null
          full_name?: string
          id?: string
          matricula?: string | null
          notes?: string | null
          refeps?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      lead_events: {
        Row: {
          actor_id: string | null
          created_at: string
          data: Json | null
          id: string
          kind: string
          lead_id: string
        }
        Insert: {
          actor_id?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          kind: string
          lead_id: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          data?: Json | null
          id?: string
          kind?: string
          lead_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lead_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lead_events_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          assigned_to: string | null
          channel_source: string | null
          classification: string | null
          codigo_vinculacion: string | null
          contact_id: string | null
          converted_member_id: string | null
          created_at: string
          dni: string | null
          edad: number | null
          id: string
          notes: string | null
          numero_tramite: string | null
          status: string
          updated_at: string
        }
        Insert: {
          assigned_to?: string | null
          channel_source?: string | null
          classification?: string | null
          codigo_vinculacion?: string | null
          contact_id?: string | null
          converted_member_id?: string | null
          created_at?: string
          dni?: string | null
          edad?: number | null
          id?: string
          notes?: string | null
          numero_tramite?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          channel_source?: string | null
          classification?: string | null
          codigo_vinculacion?: string | null
          contact_id?: string | null
          converted_member_id?: string | null
          created_at?: string
          dni?: string | null
          edad?: number | null
          id?: string
          notes?: string | null
          numero_tramite?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leads_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leads_converted_member_id_fkey"
            columns: ["converted_member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
      members: {
        Row: {
          address: string | null
          birth_date: string | null
          contact_id: string
          created_at: string
          cultivation_active: boolean
          dni: string
          fee_amount: number | null
          fee_period: string | null
          first_name: string
          id: string
          joined_at: string
          last_name: string
          last_payment_at: string | null
          next_due_date: string | null
          notes: string | null
          origin: string
          province: string | null
          source_lead_id: string | null
          status: string
          updated_at: string
        }
        Insert: {
          address?: string | null
          birth_date?: string | null
          contact_id: string
          created_at?: string
          cultivation_active?: boolean
          dni: string
          fee_amount?: number | null
          fee_period?: string | null
          first_name: string
          id?: string
          joined_at?: string
          last_name: string
          last_payment_at?: string | null
          next_due_date?: string | null
          notes?: string | null
          origin: string
          province?: string | null
          source_lead_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          address?: string | null
          birth_date?: string | null
          contact_id?: string
          created_at?: string
          cultivation_active?: boolean
          dni?: string
          fee_amount?: number | null
          fee_period?: string | null
          first_name?: string
          id?: string
          joined_at?: string
          last_name?: string
          last_payment_at?: string | null
          next_due_date?: string | null
          notes?: string | null
          origin?: string
          province?: string | null
          source_lead_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "members_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "members_source_lead_id_fkey"
            columns: ["source_lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          conversation_id: string
          created_at: string
          direction: string
          external_id: string | null
          id: string
          media_type: string | null
          media_url: string | null
          status: string | null
          text: string | null
        }
        Insert: {
          conversation_id: string
          created_at?: string
          direction: string
          external_id?: string | null
          id?: string
          media_type?: string | null
          media_url?: string | null
          status?: string | null
          text?: string | null
        }
        Update: {
          conversation_id?: string
          created_at?: string
          direction?: string
          external_id?: string | null
          id?: string
          media_type?: string | null
          media_url?: string | null
          status?: string | null
          text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          role: string
        }
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          role?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          role?: string
        }
        Relationships: []
      }
      public_submissions: {
        Row: {
          created_at: string
          id: string
          identity_hash: string | null
          ip_hash: string | null
          kind: string
        }
        Insert: {
          created_at?: string
          id?: string
          identity_hash?: string | null
          ip_hash?: string | null
          kind: string
        }
        Update: {
          created_at?: string
          id?: string
          identity_hash?: string | null
          ip_hash?: string | null
          kind?: string
        }
        Relationships: []
      }
      reprocann_cases: {
        Row: {
          appointment_id: string | null
          approved_at: string | null
          codigo_vinculacion: string | null
          contact_id: string
          created_at: string
          created_by: string | null
          credential_url: string | null
          doctor_id: string | null
          expires_at: string | null
          id: string
          member_id: string | null
          notes: string | null
          rejection_reason: string | null
          status: string
          submitted_at: string | null
          updated_at: string
        }
        Insert: {
          appointment_id?: string | null
          approved_at?: string | null
          codigo_vinculacion?: string | null
          contact_id: string
          created_at?: string
          created_by?: string | null
          credential_url?: string | null
          doctor_id?: string | null
          expires_at?: string | null
          id?: string
          member_id?: string | null
          notes?: string | null
          rejection_reason?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          appointment_id?: string | null
          approved_at?: string | null
          codigo_vinculacion?: string | null
          contact_id?: string
          created_at?: string
          created_by?: string | null
          credential_url?: string | null
          doctor_id?: string | null
          expires_at?: string | null
          id?: string
          member_id?: string | null
          notes?: string | null
          rejection_reason?: string | null
          status?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reprocann_cases_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "appointments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reprocann_cases_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reprocann_cases_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reprocann_cases_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reprocann_cases_member_id_fkey"
            columns: ["member_id"]
            isOneToOne: false
            referencedRelation: "members"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      advance_case: {
        Args: {
          p_approved_at: string
          p_case_id: string
          p_events: Json
          p_expires_at: string
          p_from_status: string
          p_new_status: string
          p_omit_pending: boolean
        }
        Returns: undefined
      }
      create_case: { Args: { p_case: Json; p_event: Json }; Returns: string }
      is_admin: { Args: never; Returns: boolean }
      requeue_reminders: {
        Args: { p_case_id: string; p_events: Json }
        Returns: undefined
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

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
