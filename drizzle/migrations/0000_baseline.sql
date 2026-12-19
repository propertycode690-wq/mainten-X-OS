--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: prevent_audit_logs_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.prevent_audit_logs_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        RAISE EXCEPTION 'audit_logs records are immutable and cannot be updated or deleted';
      END;
      $$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: allergen_audits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allergen_audits (
    id integer NOT NULL,
    tenant_id uuid,
    name character varying(255) NOT NULL,
    sku character varying(100),
    line character varying(150),
    test_method character varying(255) NOT NULL,
    target_allergen character varying(255) NOT NULL,
    status character varying(64) DEFAULT 'PENDING AUDIT'::character varying,
    auditor character varying(150),
    timestamp_str character varying(100),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: allergen_audits_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.allergen_audits_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: allergen_audits_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.allergen_audits_id_seq OWNED BY public.allergen_audits.id;


--
-- Name: allergen_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.allergen_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rule_code character varying(50),
    allergen_type character varying(100),
    cleaning_protocol character varying(255),
    required_downtime_min integer DEFAULT 60,
    validation_required boolean DEFAULT true,
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    tenant_id uuid,
    rule_id character varying(100),
    allergen_id character varying(100),
    allergen_name character varying(255),
    sku_id uuid,
    sku_code character varying(100),
    risk_level character varying(100),
    protocol text,
    changeover_restriction text,
    verification_test text,
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: api_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.api_keys (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    name character varying(255) NOT NULL,
    key_masked character varying(255) NOT NULL,
    key_hash character varying(255),
    rate_limit character varying(100) DEFAULT '500 req/min'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    key_token character varying(255),
    created_date character varying(50)
);


--
-- Name: approval_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.approval_rules (
    id character varying(50) NOT NULL,
    tenant_id uuid,
    event character varying(255) NOT NULL,
    tier character varying(100) NOT NULL,
    authorized_roles character varying(255) NOT NULL,
    compliance character varying(150),
    description text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: aps_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aps_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    line_id uuid NOT NULL,
    shift_id uuid,
    order_id uuid,
    sku_id uuid NOT NULL,
    start_time timestamp without time zone NOT NULL,
    end_time timestamp without time zone NOT NULL,
    quantity numeric(12,2) NOT NULL,
    changeover_minutes integer DEFAULT 30,
    cip_required boolean DEFAULT false,
    status character varying(50) DEFAULT 'DRAFT'::character varying NOT NULL,
    sequence_number integer DEFAULT 1,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    company_id uuid,
    order_number character varying(100),
    mrp_requirement_id uuid,
    working_days integer DEFAULT 5,
    shifts_per_day integer DEFAULT 2,
    material_status character varying(50) DEFAULT 'READY'::character varying,
    material_override boolean DEFAULT false,
    override_authorized_by character varying(255),
    override_reason text,
    approved_by character varying(255),
    approved_at timestamp without time zone,
    notes text
);


--
-- Name: asset_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.asset_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    code character varying(50),
    name character varying(150) NOT NULL,
    description text,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: assets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    line_id uuid,
    asset_code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    model_number character varying(100),
    manufacturer character varying(100),
    critical_level character varying(50) DEFAULT 'CRITICAL_P1'::character varying,
    status character varying(50) DEFAULT 'OPERATIONAL'::character varying,
    health_percent integer DEFAULT 92,
    mtbf_hours numeric(10,2) DEFAULT 412.5,
    mttr_hours numeric(10,2) DEFAULT 1.8,
    install_date timestamp without time zone,
    last_service_date timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    asset_id character varying(50),
    type character varying(100),
    line_name character varying(255),
    plant_name character varying(255),
    criticality character varying(100),
    health_score integer DEFAULT 95,
    rated_speed character varying(100),
    serial_number character varying(100),
    nameplate_power character varying(50),
    warranty_expiry character varying(50),
    operating_hours integer,
    location character varying(100),
    qr_code text,
    critical_score integer DEFAULT 50,
    stage text DEFAULT 'PACKAGING'::text
);


--
-- Name: audit_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    user_id uuid,
    action character varying(100) NOT NULL,
    entity_type character varying(100) NOT NULL,
    entity_id character varying(255) NOT NULL,
    old_values jsonb,
    new_values jsonb,
    ip_address character varying(50),
    user_agent text,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: barcode_formats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.barcode_formats (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    standard character varying(255) NOT NULL,
    use_case character varying(255) NOT NULL,
    ai_app_prefix character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: batch_history; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_history (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    batch_id character varying(100) NOT NULL,
    recipe character varying(255) NOT NULL,
    line character varying(150) NOT NULL,
    pallets character varying(150) NOT NULL,
    date character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'RELEASED'::character varying,
    coa_url character varying(255) DEFAULT 'COA-BAT-2026-0888.pdf'::character varying,
    auditor character varying(150) DEFAULT 'Dr. Rachel Thorne'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: batch_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.batch_history_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: batch_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.batch_history_id_seq OWNED BY public.batch_history.id;


--
-- Name: batch_quality_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_quality_records (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    record_id character varying(50) NOT NULL,
    batch character varying(100) NOT NULL,
    type character varying(255) NOT NULL,
    result character varying(50) DEFAULT 'PASS'::character varying,
    date character varying(50) NOT NULL,
    officer character varying(150) DEFAULT 'Dr. Rachel Thorne'::character varying,
    details text DEFAULT ''::text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: batch_quality_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.batch_quality_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: batch_quality_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.batch_quality_records_id_seq OWNED BY public.batch_quality_records.id;


--
-- Name: batch_quality_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_quality_reviews (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    batch_number character varying(100) NOT NULL,
    recipe_name character varying(255) NOT NULL,
    current_step character varying(255) NOT NULL,
    step_number integer DEFAULT 1,
    total_steps integer DEFAULT 5,
    progress_percent integer DEFAULT 0,
    line character varying(150) DEFAULT 'Line 1 (Aseptic Bottling)'::character varying,
    ccp_status character varying(100) DEFAULT 'PASSED (83.5°C)'::character varying,
    qa_status character varying(100) DEFAULT 'QA REVIEW IN PROGRESS'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: batch_quality_reviews_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.batch_quality_reviews_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: batch_quality_reviews_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.batch_quality_reviews_id_seq OWNED BY public.batch_quality_reviews.id;


--
-- Name: batch_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batch_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    batch_id uuid NOT NULL,
    step_number integer NOT NULL,
    step_name character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'PENDING'::character varying NOT NULL,
    operator_id uuid,
    verified_by uuid,
    parameters jsonb DEFAULT '{}'::jsonb,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    notes text
);


--
-- Name: batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    production_order_id uuid NOT NULL,
    batch_number character varying(100) NOT NULL,
    sku_id uuid NOT NULL,
    recipe_version character varying(50) DEFAULT 'v1.0'::character varying NOT NULL,
    tank_number character varying(50) DEFAULT 'T-01'::character varying,
    target_volume numeric(12,2) NOT NULL,
    actual_volume numeric(12,2) DEFAULT 0.00,
    uom character varying(50) DEFAULT 'Liters'::character varying NOT NULL,
    current_step integer DEFAULT 1 NOT NULL,
    progress_percent integer DEFAULT 0 NOT NULL,
    status character varying(50) DEFAULT 'Draft'::character varying NOT NULL,
    started_at timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    completed_by character varying(100),
    completed_by_user_id uuid,
    notes text
);


--
-- Name: bom_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bom_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    bom_id uuid NOT NULL,
    component_sku_id uuid,
    quantity numeric(14,4) NOT NULL,
    scrap_percentage numeric(5,2) DEFAULT 0.00,
    uom character varying(50) NOT NULL,
    sequence integer DEFAULT 1 NOT NULL,
    stage character varying(100) DEFAULT 'MIXING'::character varying,
    component_name character varying(255),
    sku_code character varying(50)
);


--
-- Name: boms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.boms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    version character varying(50) DEFAULT 'v1.0'::character varying NOT NULL,
    name character varying(255) NOT NULL,
    batch_size numeric(12,2) DEFAULT '10000'::numeric NOT NULL,
    batch_uom character varying(50) DEFAULT 'Units'::character varying NOT NULL,
    yield_percent numeric(5,2) DEFAULT 98.50,
    is_default boolean DEFAULT true NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    bom_number character varying(100),
    approval_status character varying(50) DEFAULT 'Draft'::character varying,
    created_by character varying(100) DEFAULT 'Alexander Vance'::character varying,
    effective_date timestamp without time zone
);


--
-- Name: calibrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.calibrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    instrument_name character varying(255) NOT NULL,
    certificate_number character varying(100),
    calibration_date timestamp without time zone NOT NULL,
    next_due_date timestamp without time zone NOT NULL,
    accuracy_error numeric(6,3) DEFAULT 0.02,
    status character varying(50) DEFAULT 'VALID'::character varying NOT NULL
);


--
-- Name: capa_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.capa_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    capa_number character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    root_cause_method character varying(100) DEFAULT '5_WHY'::character varying,
    root_cause_analysis jsonb DEFAULT '{}'::jsonb,
    corrective_action text NOT NULL,
    preventive_action text NOT NULL,
    target_completion_date timestamp without time zone,
    status character varying(50) DEFAULT 'IN_PROGRESS'::character varying,
    assigned_to uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    inv_id character varying(100),
    deviation_id character varying(100),
    root_cause text,
    assigned_to_name character varying(150) DEFAULT 'Dr. Rachel Thorne'::character varying,
    effectiveness_rate character varying(50) DEFAULT '98.5%'::character varying,
    target_date character varying(50),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ccp_check_revisions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ccp_check_revisions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    company_id uuid,
    plant_id uuid,
    batch_id uuid,
    check_id uuid,
    revision_number integer DEFAULT 1 NOT NULL,
    action character varying(50) NOT NULL,
    check_type character varying(50) DEFAULT 'NUMERIC'::character varying,
    measured_value numeric(10,3),
    manual_result character varying(50),
    target_value numeric(10,3),
    critical_limit_min numeric(10,3),
    critical_limit_max numeric(10,3),
    uom character varying(50),
    result character varying(50) NOT NULL,
    evaluation_notes text,
    correction_reason text,
    evaluated_by uuid,
    evaluated_by_name character varying(150),
    evaluated_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: ccp_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ccp_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    line_id uuid,
    batch_id uuid,
    ccp_code character varying(50) NOT NULL,
    ccp_name character varying(255) NOT NULL,
    target_value numeric(10,3),
    actual_value numeric(10,3),
    critical_limit_min numeric(10,3),
    critical_limit_max numeric(10,3),
    uom character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'PENDING'::character varying NOT NULL,
    operator_id uuid,
    verified_by uuid,
    checked_at timestamp without time zone DEFAULT now() NOT NULL,
    notes text,
    batch_number character varying(100),
    line_name character varying(150),
    operator character varying(150),
    equipment character varying(150),
    location character varying(150),
    test_method character varying(255),
    critical_limit character varying(255),
    corrective_action text,
    company_id uuid,
    step_id uuid,
    spec_id uuid,
    check_type character varying(50) DEFAULT 'NUMERIC'::character varying,
    manual_result character varying(50),
    evaluation_status character varying(50) DEFAULT 'PENDING'::character varying,
    evaluated_at timestamp with time zone,
    evaluated_by uuid,
    evaluated_by_name character varying(150),
    evaluation_notes text,
    original_value numeric(10,3),
    original_status character varying(50),
    is_corrected boolean DEFAULT false,
    correction_reason text,
    corrected_by uuid,
    corrected_by_name character varying(150),
    corrected_at timestamp with time zone,
    version integer DEFAULT 1
);


--
-- Name: ccp_limits; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ccp_limits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ccp_number character varying(50) NOT NULL,
    process_step character varying(255) NOT NULL,
    hazard character varying(255) NOT NULL,
    critical_limit character varying(255) NOT NULL,
    auto_divert_action character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'Critical Mandatory'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: changeover_rules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.changeover_rules (
    id character varying(64) NOT NULL,
    matrix_id character varying(64),
    from_sku_id character varying(64),
    from_sku_code character varying(64),
    from_family character varying(128),
    to_sku_id character varying(64),
    to_sku_code character varying(64),
    to_family character varying(128),
    changeover_duration_min integer DEFAULT 30,
    sanitation_class character varying(255),
    allergen_cleaning_required boolean DEFAULT false,
    notes text,
    status character varying(32) DEFAULT 'Active'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ci_capa_actions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_capa_actions (
    id character varying(100) NOT NULL,
    rca_id character varying(100),
    project_id character varying(100),
    description text NOT NULL,
    action_type character varying(50) DEFAULT 'Corrective'::character varying NOT NULL,
    owner character varying(255) NOT NULL,
    due_date character varying(50) NOT NULL,
    priority character varying(50) DEFAULT 'Medium'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Open'::character varying NOT NULL,
    completion_date character varying(50),
    evidence_notes text,
    effectiveness_result text,
    verified_by character varying(255),
    verified_at character varying(50),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying,
    tenant_id uuid,
    prevention_method character varying(120),
    created_by character varying(255)
);


--
-- Name: ci_capex_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_capex_projects (
    id character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    line_id character varying(100) NOT NULL,
    asset_id character varying(100) NOT NULL,
    linked_rca_id character varying(100),
    linked_project_id character varying(100),
    budget numeric(12,2) DEFAULT 0.00 NOT NULL,
    estimated_cost numeric(12,2) DEFAULT 0.00 NOT NULL,
    actual_cost numeric(12,2) DEFAULT 0.00 NOT NULL,
    engineering_justification text NOT NULL,
    status character varying(100) DEFAULT 'Budget Approved'::character varying NOT NULL,
    owner character varying(255) NOT NULL,
    target_commission_date character varying(50) NOT NULL,
    dossier_ref character varying(100) NOT NULL,
    approval_status character varying(100) DEFAULT 'Approved by Plant GM'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id uuid
);


--
-- Name: ci_ideas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_ideas (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'OEE_IMPROVEMENT'::character varying NOT NULL,
    problem_statement text NOT NULL,
    proposed_solution text NOT NULL,
    estimated_savings numeric(12,2) DEFAULT 0.00,
    status character varying(50) DEFAULT 'PROPOSED'::character varying NOT NULL,
    submitted_by uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: ci_losses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_losses (
    id character varying(100) NOT NULL,
    category character varying(100) NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    line_id character varying(100) NOT NULL,
    asset_id character varying(100) NOT NULL,
    event_name character varying(255) NOT NULL,
    hours_lost numeric(8,2) DEFAULT 0.00 NOT NULL,
    units_lost integer DEFAULT 0 NOT NULL,
    financial_impact_usd numeric(12,2) DEFAULT 0.00 NOT NULL,
    linked_rca_id character varying(100),
    linked_project_id character varying(100),
    trend character varying(50) DEFAULT 'Tracked'::character varying NOT NULL,
    date character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying,
    tenant_id uuid,
    line_name character varying(255),
    asset_name character varying(255),
    start_time character varying(50),
    end_time character varying(50),
    rework_quantity integer DEFAULT 0,
    input_quantity numeric(12,2),
    actual_output numeric(12,2),
    expected_output numeric(12,2),
    record_type character varying(50),
    material_name character varying(255),
    batch_number character varying(100),
    issue_category character varying(120),
    reported_by character varying(255)
);


--
-- Name: ci_projects; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_projects (
    id character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    type character varying(100) DEFAULT 'Kaizen Event'::character varying NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    line_id character varying(100) NOT NULL,
    asset_id character varying(100),
    linked_rca_id character varying(100),
    sponsor character varying(255) NOT NULL,
    owner character varying(255) NOT NULL,
    start_date character varying(50) NOT NULL,
    target_date character varying(50) NOT NULL,
    status character varying(100) DEFAULT 'In Progress'::character varying NOT NULL,
    progress integer DEFAULT 0 NOT NULL,
    baseline_metric character varying(255) NOT NULL,
    target_metric character varying(255) NOT NULL,
    current_metric character varying(255) NOT NULL,
    projected_savings_annual numeric(12,2) DEFAULT 0.00 NOT NULL,
    realized_savings_ytd numeric(12,2) DEFAULT 0.00 NOT NULL,
    benefit_status character varying(100) DEFAULT 'Draft'::character varying NOT NULL,
    locked_by character varying(255),
    locked_at character varying(50),
    unlock_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id uuid
);


--
-- Name: ci_rca_evidence; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_rca_evidence (
    id character varying(100) NOT NULL,
    rca_id character varying(100) NOT NULL,
    type character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    details text NOT NULL,
    file_url text,
    uploaded_by character varying(255) NOT NULL,
    date character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sample_id character varying(100),
    updated_by character varying(255),
    updated_at timestamp without time zone,
    activity_history jsonb DEFAULT '[]'::jsonb
);


--
-- Name: ci_rca_hypotheses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_rca_hypotheses (
    id character varying(100) NOT NULL,
    rca_id character varying(100) NOT NULL,
    statement text NOT NULL,
    test_method text NOT NULL,
    evidence_result text,
    validation_status character varying(100) DEFAULT 'In Progress'::character varying NOT NULL,
    validated_by character varying(255),
    validated_at character varying(50),
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: ci_rca_investigations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_rca_investigations (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    title character varying(255) NOT NULL,
    asset_id character varying(100) NOT NULL,
    asset_name character varying(255) NOT NULL,
    line_id character varying(100) NOT NULL,
    line_name character varying(255) NOT NULL,
    source_breakdown_id character varying(100),
    source_work_order_id character varying(100),
    severity character varying(50) DEFAULT 'High'::character varying NOT NULL,
    status character varying(100) DEFAULT 'Open'::character varying NOT NULL,
    current_phase character varying(100) DEFAULT 'Event'::character varying NOT NULL,
    problem_statement text NOT NULL,
    lead_investigator character varying(255) NOT NULL,
    team_members jsonb DEFAULT '[]'::jsonb,
    event_date character varying(50) NOT NULL,
    days_active integer DEFAULT 0,
    why_tree jsonb DEFAULT '[]'::jsonb,
    eight_d jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying
);


--
-- Name: ci_reliability_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_reliability_records (
    id character varying(100) NOT NULL,
    asset_id character varying(100) NOT NULL,
    asset_name character varying(255) NOT NULL,
    line_id character varying(100) NOT NULL,
    line_name character varying(255) NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    failures_count integer DEFAULT 0 NOT NULL,
    total_downtime_min integer DEFAULT 0 NOT NULL,
    mtbf_hrs integer DEFAULT 0 NOT NULL,
    mttr_min integer DEFAULT 0 NOT NULL,
    last_failure_date character varying(50) NOT NULL,
    failure_category character varying(100) NOT NULL,
    criticality character varying(50) DEFAULT 'Medium'::character varying NOT NULL,
    is_bad_actor boolean DEFAULT false NOT NULL,
    bad_actor_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying,
    tenant_id uuid
);


--
-- Name: ci_standards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_standards (
    id character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    type character varying(100) DEFAULT 'Controlled SOP'::character varying NOT NULL,
    version character varying(50) DEFAULT 'v1.0'::character varying NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    line_id character varying(100),
    asset_id character varying(100),
    source_project_id character varying(100),
    source_rca_id character varying(100),
    owner character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    effective_date character varying(50) NOT NULL,
    review_date character varying(50) NOT NULL,
    approved_by character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id uuid
);


--
-- Name: ci_verified_solutions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ci_verified_solutions (
    id character varying(100) NOT NULL,
    asset_id character varying(100) NOT NULL,
    asset_name character varying(255) NOT NULL,
    failure_mode character varying(255) NOT NULL,
    symptom text NOT NULL,
    root_cause text NOT NULL,
    solution_steps text NOT NULL,
    parts_used character varying(255),
    source_rca_id character varying(100),
    verified_by character varying(255) NOT NULL,
    verified_date character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'Published'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    tenant_id uuid
);


--
-- Name: cleaning_verifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cleaning_verifications (
    id integer NOT NULL,
    tenant_id uuid,
    verified boolean DEFAULT false,
    atp_test_result character varying(100) DEFAULT '4.2 RLU (PASSED)'::character varying,
    microbial_residue character varying(100) DEFAULT '0.00% Zero Trace'::character varying,
    target_limit character varying(100) DEFAULT '<10 RLU'::character varying,
    loop character varying(255) DEFAULT 'CIP Loop 01'::character varying,
    notes text DEFAULT ''::text,
    verified_at timestamp with time zone,
    verified_by character varying(150) DEFAULT 'Dr. Rachel Thorne'::character varying,
    status character varying(64) DEFAULT 'PENDING'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: cleaning_verifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.cleaning_verifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: cleaning_verifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.cleaning_verifications_id_seq OWNED BY public.cleaning_verifications.id;


--
-- Name: companies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.companies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(255) NOT NULL,
    code character varying(50),
    industry character varying(100),
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    tax_id character varying(100),
    currency character varying(50),
    hq_location character varying(255),
    fiscal_year_start character varying(50)
);


--
-- Name: credential_reset_tokens; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.credential_reset_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    user_id uuid NOT NULL,
    purpose character varying(40) NOT NULL,
    token_hash character varying(128) NOT NULL,
    expires_at timestamp without time zone NOT NULL,
    used_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: criticality_levels; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.criticality_levels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    code character varying(50),
    name character varying(150) NOT NULL,
    description text,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: customer_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.customer_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    order_number character varying(100) NOT NULL,
    customer_name character varying(255) NOT NULL,
    sku_id uuid NOT NULL,
    quantity numeric(12,2) NOT NULL,
    priority character varying(50) DEFAULT 'NORMAL'::character varying,
    requested_date timestamp without time zone NOT NULL,
    scheduled_date timestamp without time zone,
    status character varying(50) DEFAULT 'CONFIRMED'::character varying NOT NULL,
    delivery_address text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    uom character varying(50)
);


--
-- Name: data_health_broken_relationships; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_broken_relationships (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    from_entity character varying(255) NOT NULL,
    to_entity character varying(255) NOT NULL,
    relationship character varying(255) NOT NULL,
    issue text NOT NULL,
    status character varying(50) DEFAULT 'Unlinked'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: data_health_duplicates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_duplicates (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    entity_type character varying(255) NOT NULL,
    primary_record character varying(255) NOT NULL,
    duplicate_record character varying(255) NOT NULL,
    similarity character varying(50) DEFAULT '95% Match'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Potential Duplicate'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: data_health_invalid_references; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_invalid_references (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    parent_table character varying(255) NOT NULL,
    referenced_field character varying(255) DEFAULT 'Foreign Key ID'::character varying NOT NULL,
    foreign_id character varying(255) NOT NULL,
    issue text NOT NULL,
    status character varying(50) DEFAULT 'Broken Key'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: data_health_missing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_missing (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    table_name character varying(255) NOT NULL,
    record_key character varying(255) NOT NULL,
    field_name character varying(255) NOT NULL,
    suggestion text NOT NULL,
    status character varying(50) DEFAULT 'Open'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: data_health_remediations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_remediations (
    id character varying(64) NOT NULL,
    tenant_id character varying(64),
    rule character varying(255) NOT NULL,
    affected_table character varying(255) NOT NULL,
    records_healed integer DEFAULT 1,
    status character varying(64) DEFAULT 'Auto-Healed'::character varying,
    execution_timestamp character varying(64),
    details text,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: data_health_stale_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_health_stale_records (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    name character varying(255) NOT NULL,
    table_name character varying(255) NOT NULL,
    last_produced character varying(100) NOT NULL,
    inventory_on_hand character varying(50) DEFAULT '0'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Stale / Obsolete'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: data_migration_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.data_migration_batches (
    id character varying(64) NOT NULL,
    tenant_id character varying(64),
    target character varying(255) NOT NULL,
    connector character varying(255) NOT NULL,
    transferred character varying(100) NOT NULL,
    conformity character varying(50) NOT NULL,
    status character varying(100) NOT NULL,
    records_count integer DEFAULT 0,
    details jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: demo_requests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.demo_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    plant_name character varying(255),
    status character varying(50) DEFAULT 'NEW'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: departments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.departments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    manager_name character varying(255),
    is_active boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    plant_id character varying(100),
    cost_center character varying(100),
    status character varying(50) DEFAULT 'Active'::character varying,
    dept_head character varying(255),
    operating_shifts character varying(100)
);


--
-- Name: deviations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.deviations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    deviation_number character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    description text NOT NULL,
    category character varying(100) DEFAULT 'PROCESS_DEVIATION'::character varying,
    severity character varying(50) DEFAULT 'MAJOR'::character varying,
    status character varying(50) DEFAULT 'UNDER_INVESTIGATION'::character varying,
    reported_by uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    hold_id character varying(100),
    reported_by_name character varying(150),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: digital_signatures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.digital_signatures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    user_id uuid NOT NULL,
    entity_type character varying(100) NOT NULL,
    entity_id character varying(255) NOT NULL,
    meaning character varying(255) NOT NULL,
    comments text,
    signed_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: documents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    doc_code character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'SOP'::character varying NOT NULL,
    version character varying(50) DEFAULT 'v1.0'::character varying NOT NULL,
    file_url text,
    status character varying(50) DEFAULT 'APPROVED'::character varying NOT NULL,
    author_id uuid,
    approved_by uuid,
    effective_date timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: downtime_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.downtime_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    line_id uuid NOT NULL,
    asset_id uuid,
    order_id uuid,
    reason_code character varying(100) NOT NULL,
    category character varying(100) DEFAULT 'UNPLANNED_STOPPAGE'::character varying NOT NULL,
    start_time timestamp without time zone NOT NULL,
    end_time timestamp without time zone,
    duration_minutes integer DEFAULT 0 NOT NULL,
    comments text,
    logged_by uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    stage text DEFAULT 'PACKAGING'::text
);


--
-- Name: employee_skills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.employee_skills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    employee_id character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    email character varying(255),
    department character varying(150) DEFAULT 'Production Operations'::character varying NOT NULL,
    department_id character varying(50) DEFAULT 'DEP-01'::character varying,
    role character varying(150) DEFAULT 'Line Operator'::character varying NOT NULL,
    plant_id character varying(50) DEFAULT 'PLT-01'::character varying,
    plant_name character varying(150) DEFAULT 'Indore Plant'::character varying,
    skill_level character varying(100) DEFAULT 'Level 2 (Certified Operator)'::character varying NOT NULL,
    skills jsonb DEFAULT '[]'::jsonb NOT NULL,
    certifications jsonb DEFAULT '[]'::jsonb NOT NULL,
    assigned_line_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: erp_connector_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_connector_config (
    id character varying(100) DEFAULT 'SAP_S4HANA'::character varying NOT NULL,
    tenant_id uuid,
    system_type character varying(100) DEFAULT 'SAP S/4HANA'::character varying,
    gateway_endpoint character varying(255) DEFAULT 'sap-prod-gw.corp.flowstate.io:3300'::character varying,
    client_system character varying(100) DEFAULT 'PRD_100 • S4H_CORP'::character varying,
    auth_mode character varying(100) DEFAULT 'OAuth2 mTLS Certificate'::character varying,
    status character varying(50) DEFAULT 'Connected'::character varying,
    sync_frequency character varying(50) DEFAULT '15 Mins'::character varying,
    sync_status character varying(100) DEFAULT 'Synchronized (Last: 2 mins ago)'::character varying,
    connector_health character varying(50) DEFAULT '100%'::character varying,
    error_queue character varying(50) DEFAULT '0 Errors'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: erp_sync_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.erp_sync_events (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    "time" character varying(100) NOT NULL,
    event_type character varying(100) NOT NULL,
    entity_scope character varying(255) NOT NULL,
    records_processed character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'Success'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: exceptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.exceptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    exception_code character varying(100) NOT NULL,
    severity character varying(50) DEFAULT 'P1'::character varying NOT NULL,
    module character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    description text NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL,
    reported_at timestamp without time zone DEFAULT now() NOT NULL,
    resolved_at timestamp without time zone,
    stage text DEFAULT 'PACKAGING'::text
);


--
-- Name: executive_risks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.executive_risks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    risk_code character varying(40) NOT NULL,
    title text NOT NULL,
    probability character varying(20) DEFAULT 'Medium'::character varying NOT NULL,
    impact character varying(20) DEFAULT 'High'::character varying NOT NULL,
    owner character varying(255),
    status character varying(30) DEFAULT 'Open'::character varying NOT NULL,
    mitigation_action text,
    mitigation_target_date date,
    created_by uuid,
    mitigated_by uuid,
    mitigated_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: failure_codes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.failure_codes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    code character varying(50) NOT NULL,
    symptom character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'MECHANICAL'::character varying NOT NULL,
    standard_resolution text,
    success_count integer DEFAULT 1
);


--
-- Name: finished_goods; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.finished_goods (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    sku character varying(100) NOT NULL,
    product_name character varying(255) NOT NULL,
    finished_lot character varying(100) NOT NULL,
    batch_number character varying(100) NOT NULL,
    quantity character varying(100) NOT NULL,
    storage_location character varying(255) NOT NULL,
    production_date date DEFAULT CURRENT_DATE,
    expiry_date date,
    qa_status character varying(50) DEFAULT 'QA Released'::character varying,
    pallet_serial character varying(150),
    shipment_status character varying(50) DEFAULT 'Ready to Ship'::character varying,
    destination character varying(255),
    temp_check character varying(100) DEFAULT 'Ambient Controlled'::character varying,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: forecasts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.forecasts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    period character varying(50) NOT NULL,
    baseline_demand numeric(12,2) NOT NULL,
    promo_uplift numeric(12,2) DEFAULT 0.00,
    override_quantity numeric(12,2),
    final_forecast numeric(12,2) NOT NULL,
    mape_accuracy numeric(5,2) DEFAULT 94.60,
    model_type character varying(100) DEFAULT 'EXPONENTIAL_SMOOTHING'::character varying,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    owner character varying(255) DEFAULT 'Elena Rostova'::character varying,
    reason text,
    status character varying(50) DEFAULT 'Submitted'::character varying,
    uom character varying(50),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: goods_receipts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.goods_receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    grn_number character varying(100) NOT NULL,
    po_number character varying(100),
    vendor_name character varying(255) NOT NULL,
    received_by uuid,
    received_date timestamp without time zone DEFAULT now() NOT NULL,
    status character varying(50) DEFAULT 'COMPLETED'::character varying NOT NULL,
    items jsonb DEFAULT '[]'::jsonb,
    lot_number character varying(100),
    dock_bay character varying(100),
    carrier character varying(100),
    truck_number character varying(100),
    bol_number character varying(100),
    temperature character varying(64),
    qa_status character varying(64)
);


--
-- Name: inventory_lots; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_lots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    lot_number character varying(100) NOT NULL,
    lot_type character varying(50) NOT NULL,
    supplier_name character varying(255),
    supplier_lot_number character varying(100),
    initial_quantity numeric(14,4) NOT NULL,
    current_quantity numeric(14,4) NOT NULL,
    reserved_quantity numeric(14,4) DEFAULT 0.00 NOT NULL,
    uom character varying(50) NOT NULL,
    location_bin_id uuid,
    mfg_date timestamp without time zone,
    expiry_date timestamp without time zone,
    status character varying(50) DEFAULT 'RELEASED'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    company_id uuid,
    received_date timestamp with time zone,
    CONSTRAINT inventory_lots_current_quantity_check CHECK ((current_quantity >= (0)::numeric))
);


--
-- Name: inventory_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.inventory_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    lot_id uuid NOT NULL,
    type character varying(50) NOT NULL,
    quantity numeric(14,4) NOT NULL,
    uom character varying(50) NOT NULL,
    from_bin_id uuid,
    to_bin_id uuid,
    reference_type character varying(100),
    reference_id character varying(255),
    notes text,
    performed_by uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    company_id uuid,
    sku_id uuid,
    processing_order_id uuid,
    actual_consumption_id uuid,
    previous_quantity numeric(14,4),
    remaining_quantity numeric(14,4),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: iot_gateways; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.iot_gateways (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    name character varying(255) NOT NULL,
    protocol character varying(100) NOT NULL,
    endpoint_url character varying(255),
    connected_nodes integer DEFAULT 0 NOT NULL,
    telemetry_rate character varying(50) DEFAULT '10 Hz'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Connected'::character varying NOT NULL,
    last_ping_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying,
    gateway_id character varying(100),
    gateway_name character varying(255),
    ip_address character varying(50)
);


--
-- Name: labour_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.labour_allocations (
    id character varying(64) NOT NULL,
    tenant_id uuid,
    plant_id character varying(64) DEFAULT 'PLT-01'::character varying,
    shift character varying(50) DEFAULT 'Shift A'::character varying,
    line character varying(255) NOT NULL,
    line_id character varying(64),
    required integer DEFAULT 1 NOT NULL,
    assigned integer DEFAULT 0 NOT NULL,
    supervisor character varying(255) NOT NULL,
    supervisor_id character varying(64),
    status character varying(50) DEFAULT 'Full Coverage'::character varying,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: labour_standards; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.labour_standards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    standard_id character varying(50),
    line_id character varying(50),
    line_name character varying(255),
    standard_crew integer DEFAULT 8,
    std_labor_hours_per_1k_units numeric DEFAULT 2.0,
    direct_cost_per_hour character varying(50) DEFAULT '$25.00'::character varying,
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    tenant_id uuid
);


--
-- Name: line_readiness; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.line_readiness (
    id integer NOT NULL,
    tenant_id uuid,
    line character varying(255) NOT NULL,
    line_code character varying(50) NOT NULL,
    safety character varying(50) DEFAULT 'PASSED'::character varying,
    sanitation character varying(50) DEFAULT 'PASSED'::character varying,
    mechanical character varying(50) DEFAULT 'PASSED'::character varying,
    status character varying(50) DEFAULT 'READY'::character varying,
    speed_target character varying(50),
    last_inspection character varying(100) DEFAULT 'Just now'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: line_readiness_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.line_readiness_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: line_readiness_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.line_readiness_id_seq OWNED BY public.line_readiness.id;


--
-- Name: line_targets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.line_targets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_id character varying(50),
    plant_id character varying(50) DEFAULT 'PLT-01'::character varying,
    line_id character varying(50) NOT NULL,
    line_name character varying(255),
    sku_id character varying(50),
    sku_code character varying(50),
    sku_name character varying(255),
    shift character varying(100) DEFAULT 'Morning Shift (A)'::character varying,
    target_quantity integer DEFAULT 0,
    target_oee_pct numeric(5,2) DEFAULT 85.00,
    target_speed_bpm integer DEFAULT 250,
    effective_date timestamp without time zone DEFAULT now(),
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    target_hb character varying(100),
    std_run_rate numeric,
    planned_oee numeric,
    planned_units_per_hour numeric,
    planned_yield_pct numeric,
    changeover_time_min numeric
);


--
-- Name: lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    plant_id uuid,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    line_type character varying(100) DEFAULT 'BOTTLING'::character varying,
    nominal_speed_bpm integer DEFAULT 250,
    status character varying(50) DEFAULT 'Active'::character varying,
    health_score integer DEFAULT 94,
    created_at timestamp without time zone DEFAULT now()
);


--
-- Name: location_bins; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.location_bins (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    warehouse_id uuid NOT NULL,
    bin_code character varying(50) NOT NULL,
    aisle character varying(20),
    rack character varying(20),
    shelf character varying(20),
    bin character varying(20),
    zone character varying(50) DEFAULT 'AMBIENT'::character varying,
    is_occupied boolean DEFAULT false NOT NULL,
    max_capacity numeric(14,4)
);


--
-- Name: lot_genealogies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lot_genealogies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    parent_lot_id uuid NOT NULL,
    child_lot_id uuid NOT NULL,
    batch_id uuid,
    quantity_used numeric(14,4) NOT NULL,
    uom character varying(50) NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: machine_telemetry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.machine_telemetry (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    asset_id character varying(100) NOT NULL,
    asset_code character varying(100) NOT NULL,
    "timestamp" timestamp with time zone DEFAULT now() NOT NULL,
    status character varying(50) DEFAULT 'RUNNING'::character varying NOT NULL,
    production_count integer DEFAULT 0 NOT NULL,
    speed numeric(10,2) DEFAULT 0.00 NOT NULL,
    cycle_time numeric(8,2) DEFAULT 0.00 NOT NULL,
    downtime integer DEFAULT 0 NOT NULL,
    vibration numeric(8,3) DEFAULT 0.000,
    temperature numeric(8,2) DEFAULT 0.00,
    pressure numeric(8,2) DEFAULT 0.00,
    rpm integer DEFAULT 0,
    power_kw numeric(8,2) DEFAULT 0.00,
    flow_rate numeric(10,2) DEFAULT 0.00,
    fault_code character varying(100),
    alarm text,
    source character varying(50) DEFAULT 'SIMULATOR'::character varying NOT NULL,
    raw_payload jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: maintenance_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.maintenance_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    report_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) NOT NULL,
    description text,
    frequency character varying(50) DEFAULT 'Monthly'::character varying NOT NULL,
    target_module character varying(50) DEFAULT 'assets'::character varying NOT NULL,
    data_points integer DEFAULT 0,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    last_generated_at timestamp with time zone,
    last_export_format character varying(20) DEFAULT 'CSV'::character varying,
    regulatory_standard character varying(100) DEFAULT 'ISO 55001 / FDA CFR 21'::character varying,
    created_by character varying(100) DEFAULT 'System'::character varying,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: mrp_requirements; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.mrp_requirements (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    gross_requirement numeric(14,4) NOT NULL,
    available_stock numeric(14,4) NOT NULL,
    reserved_stock numeric(14,4) DEFAULT 0.00,
    scheduled_receipts numeric(14,4) DEFAULT 0.00,
    net_shortage numeric(14,4) NOT NULL,
    required_date timestamp without time zone NOT NULL,
    status character varying(50) DEFAULT 'SHORTAGE_ALERT'::character varying,
    calculated_at timestamp without time zone DEFAULT now() NOT NULL,
    safety_stock numeric(14,4) DEFAULT 1000.00,
    suggested_action character varying(255),
    category character varying(100),
    uom character varying(50),
    material_name character varying(255),
    sku_code character varying(100),
    calculation_trace jsonb,
    requires_purchase_order boolean DEFAULT false,
    supplier_name character varying(255),
    lead_time_days integer,
    approved_by character varying(255),
    approved_at timestamp without time zone
);


--
-- Name: ncrs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ncrs (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    ncr_number character varying(50) NOT NULL,
    part character varying(255) NOT NULL,
    reason text NOT NULL,
    severity character varying(50) DEFAULT 'HIGH'::character varying,
    status character varying(50) DEFAULT 'PENDING QA REVIEW'::character varying,
    disposition character varying(100) DEFAULT 'QUARANTINED'::character varying,
    reported_by character varying(150) DEFAULT 'Dr. Rachel Evans'::character varying,
    date character varying(50),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: ncrs_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.ncrs_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: ncrs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.ncrs_id_seq OWNED BY public.ncrs.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    user_id uuid,
    title character varying(255) NOT NULL,
    message text NOT NULL,
    category character varying(100) DEFAULT 'SYSTEM'::character varying NOT NULL,
    severity character varying(50) DEFAULT 'INFO'::character varying NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    link_url text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    target_role character varying(100) DEFAULT 'ALL'::character varying
);


--
-- Name: operations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.operations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    operation_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    sequence integer DEFAULT 10,
    department character varying(100) DEFAULT 'Packaging'::character varying,
    std_duration_min integer DEFAULT 45,
    setup_duration_min integer DEFAULT 15,
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    code character varying(50),
    tenant_id uuid
);


--
-- Name: packaging; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.packaging (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pack_code character varying(50) NOT NULL,
    name character varying(255),
    sku_id character varying(100),
    sku_code character varying(50),
    sku_name character varying(255),
    units_per_pack integer DEFAULT 24,
    pack_type character varying(255) DEFAULT 'Corrugated Tray & Shrink Wrap'::character varying,
    case_configuration character varying(255) DEFAULT '4x6 Units (24 Count)'::character varying,
    pallet_configuration character varying(255) DEFAULT '60 Cases / 1,440 Units per Pallet'::character varying,
    pallet_count integer DEFAULT 60,
    packaging_uom character varying(50) DEFAULT 'CASE-24'::character varying,
    tare_weight_kg numeric(10,2) DEFAULT 12.50,
    gross_weight_kg numeric(10,2) DEFAULT 12.50,
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    tenant_id uuid
);


--
-- Name: payment_webhooks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_webhooks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id character varying(150) NOT NULL,
    event_type character varying(100) NOT NULL,
    payload jsonb NOT NULL,
    status character varying(50) DEFAULT 'PROCESSED'::character varying NOT NULL,
    error text,
    processed_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    subscription_id uuid,
    order_id character varying(100) NOT NULL,
    payment_id character varying(100),
    amount numeric(12,2) NOT NULL,
    currency character varying(10) DEFAULT 'INR'::character varying NOT NULL,
    status character varying(50) DEFAULT 'CREATED'::character varying NOT NULL,
    method character varying(50),
    receipt_number character varying(100),
    razorpay_signature character varying(255),
    notes jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.permissions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(150) NOT NULL,
    module character varying(100) NOT NULL,
    action character varying(100) NOT NULL,
    description text,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plans (
    id character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    subtitle text,
    price_monthly numeric(12,2) DEFAULT 0 NOT NULL,
    price_annual numeric(12,2) DEFAULT 0 NOT NULL,
    currency character varying(10) DEFAULT 'CAD'::character varying NOT NULL,
    duration character varying(50) DEFAULT 'Unlimited'::character varying NOT NULL,
    user_limit integer DEFAULT 10 NOT NULL,
    access_level character varying(50) DEFAULT 'Standard'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    is_popular boolean DEFAULT false NOT NULL,
    cta_text character varying(100) DEFAULT 'Choose Plan'::character varying NOT NULL,
    modules jsonb DEFAULT '[]'::jsonb NOT NULL,
    features jsonb DEFAULT '[]'::jsonb NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: plants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.plants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    city character varying(100) NOT NULL,
    state character varying(100),
    country character varying(100) DEFAULT 'India'::character varying,
    timezone character varying(100) DEFAULT 'Asia/Kolkata'::character varying NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    daily_capacity character varying(100) DEFAULT '350,000 Units/Day'::character varying
);


--
-- Name: platform_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_settings (
    id character varying(100) DEFAULT 'global'::character varying NOT NULL,
    platform_name character varying(255) DEFAULT 'MaintenX-OS'::character varying NOT NULL,
    support_email character varying(255) DEFAULT 'support@maintenx.com'::character varying NOT NULL,
    require_2fa boolean DEFAULT true NOT NULL,
    enforce_strong_passwords boolean DEFAULT true NOT NULL,
    log_all_ips boolean DEFAULT true NOT NULL,
    maintenance_mode boolean DEFAULT false NOT NULL,
    maintenance_message text,
    default_currency character varying(10) DEFAULT 'CAD'::character varying NOT NULL,
    smtp_config jsonb DEFAULT '{}'::jsonb,
    branding jsonb DEFAULT '{}'::jsonb,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    security_policies jsonb DEFAULT '{}'::jsonb,
    system_config jsonb DEFAULT '{}'::jsonb
);


--
-- Name: pm_capacity_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_capacity_plans (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    line_id character varying(100) NOT NULL,
    line_name character varying(255) NOT NULL,
    week_code character varying(50) NOT NULL,
    available_hours numeric(8,2) NOT NULL,
    planned_hours numeric(8,2) NOT NULL,
    utilization_percent numeric(5,2) NOT NULL,
    status character varying(50) DEFAULT 'Optimal'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pm_exceptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_exceptions (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    title character varying(255) NOT NULL,
    severity character varying(50) NOT NULL,
    category character varying(100) NOT NULL,
    asset_or_order character varying(255),
    impact_description text NOT NULL,
    owner character varying(255) DEFAULT 'Unassigned'::character varying NOT NULL,
    escalation_level character varying(100) DEFAULT 'L1 - Shift Supervisor'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    resolution_notes text,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying
);


--
-- Name: pm_hb_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_hb_logs (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    pitch_id character varying(100) NOT NULL,
    hour_window character varying(100) NOT NULL,
    target_units integer NOT NULL,
    actual_units integer NOT NULL,
    delta integer NOT NULL,
    cumulative_delta integer NOT NULL,
    variance_reason text,
    corrective_action text,
    shift_code character varying(50) DEFAULT 'Shift A'::character varying NOT NULL,
    logged_date character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying
);


--
-- Name: pm_machine_telemetry; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_machine_telemetry (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    machine_code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    line_id character varying(100) NOT NULL,
    status character varying(50) DEFAULT 'RUNNING'::character varying NOT NULL,
    speed_bph integer DEFAULT 4200 NOT NULL,
    rated_speed_bph integer DEFAULT 4500 NOT NULL,
    target_count integer DEFAULT 30000 NOT NULL,
    produced_count integer DEFAULT 28400 NOT NULL,
    scrap_count integer DEFAULT 210 NOT NULL,
    runtime_hours numeric(6,2) DEFAULT 6.80 NOT NULL,
    downtime_minutes integer DEFAULT 18 NOT NULL,
    efficiency_percent numeric(5,2) DEFAULT 94.20 NOT NULL,
    current_order character varying(100) DEFAULT 'PO-2026-001'::character varying,
    operator character varying(255) DEFAULT 'Rajesh Sharma'::character varying,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage character varying(50) DEFAULT 'PACKAGING'::character varying,
    process_parameters jsonb DEFAULT '{}'::jsonb
);


--
-- Name: pm_planning_constraints; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_planning_constraints (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    constraint_type character varying(100) NOT NULL,
    rule_description text NOT NULL,
    affected_line character varying(100) NOT NULL,
    schedule_impact character varying(255) NOT NULL,
    risk_level character varying(50) DEFAULT 'Medium'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pm_production_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_production_schedules (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    sku_id character varying(100),
    sku_name character varying(255) NOT NULL,
    line_id character varying(100) NOT NULL,
    line_name character varying(255) NOT NULL,
    planned_quantity integer NOT NULL,
    start_time character varying(50) NOT NULL,
    end_time character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'Scheduled'::character varying NOT NULL,
    locked boolean DEFAULT false NOT NULL,
    attainment_percent numeric(5,2) DEFAULT 98.50,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: pm_recovery_plans; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_recovery_plans (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    scenario_name character varying(255) DEFAULT 'Recovery Scenario'::character varying NOT NULL,
    speed_boost_percent numeric(5,2) NOT NULL,
    overtime_hours numeric(5,2) NOT NULL,
    projected_recovery_units integer NOT NULL,
    feasibility_percent numeric(5,2) NOT NULL,
    estimated_cost_usd numeric(10,2) NOT NULL,
    applied_at timestamp with time zone DEFAULT now() NOT NULL,
    type character varying(100),
    status character varying(50),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: pm_schedule_versions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_schedule_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    version_id character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'Draft'::character varying NOT NULL,
    created_by character varying(255) DEFAULT 'Elena Rostova (Lead Planner)'::character varying,
    orders_count integer DEFAULT 4,
    total_planned_hours numeric(8,2) DEFAULT 80.00,
    utilization_percent numeric(5,2) DEFAULT 90.00,
    reason text,
    changes_description text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: pm_schedules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_schedules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    schedule_code character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    frequency character varying(50) DEFAULT 'MONTHLY'::character varying NOT NULL,
    interval_days integer DEFAULT 30 NOT NULL,
    last_performed_date timestamp without time zone,
    next_due_date timestamp without time zone NOT NULL,
    status character varying(50) DEFAULT 'SCHEDULED'::character varying NOT NULL,
    checklist_template jsonb DEFAULT '[]'::jsonb,
    is_active boolean DEFAULT true NOT NULL,
    stage text DEFAULT 'PACKAGING'::text
);


--
-- Name: pm_shift_handoffs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pm_shift_handoffs (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying NOT NULL,
    shift_from character varying(50) NOT NULL,
    shift_to character varying(50) NOT NULL,
    handed_over_by character varying(255) NOT NULL,
    received_by character varying(255) NOT NULL,
    units_produced integer DEFAULT 0 NOT NULL,
    scrap_units integer DEFAULT 0 NOT NULL,
    notes text NOT NULL,
    signature_status character varying(50) DEFAULT 'Digitally Signed'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: preop_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.preop_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    line_id uuid,
    line_name character varying(150),
    batch_id uuid,
    batch_number character varying(150),
    category character varying(150) NOT NULL,
    name character varying(255) NOT NULL,
    spec character varying(255) NOT NULL,
    criticality character varying(100) DEFAULT 'Critical GMP'::character varying NOT NULL,
    method character varying(150),
    passed boolean,
    notes text,
    inspector_name character varying(150),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: process_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.process_checks (
    id integer NOT NULL,
    tenant_id uuid,
    name character varying(255) NOT NULL,
    parameter character varying(255) NOT NULL,
    target character varying(255) NOT NULL,
    actual character varying(255) NOT NULL,
    line character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'OK'::character varying,
    timestamp_str character varying(100),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: process_checks_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.process_checks_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: process_checks_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.process_checks_id_seq OWNED BY public.process_checks.id;


--
-- Name: product_checks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_checks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    check_code character varying(50) NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    line_id uuid,
    batch_id uuid,
    check_type character varying(255) NOT NULL,
    batch_number character varying(100),
    sku_name character varying(150),
    line_name character varying(100),
    target_spec character varying(150) NOT NULL,
    measured_value character varying(150) NOT NULL,
    status character varying(50) DEFAULT 'PASS'::character varying NOT NULL,
    notes text,
    checked_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: product_families; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.product_families (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    description text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    category character varying(100) DEFAULT 'Finished Goods'::character varying,
    plant_id uuid,
    allergen_risk character varying(100) DEFAULT 'None'::character varying,
    standard_margin character varying(20) DEFAULT '55.0%'::character varying,
    status character varying(50) DEFAULT 'Active'::character varying,
    effective_from date,
    effective_to date
);


--
-- Name: production_lines; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.production_lines (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    work_center_id uuid,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    line_type character varying(100) DEFAULT 'BOTTLING'::character varying,
    nominal_speed_bpm integer DEFAULT 250,
    status character varying(50) DEFAULT 'RUNNING'::character varying,
    health_score integer DEFAULT 94,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    line_code character varying(100),
    rated_speed character varying(100),
    rated_speed_bph integer,
    type character varying(100),
    plant_name character varying(255),
    supervisor_name character varying(255),
    supervisor_id character varying(100),
    rated_oee character varying(50),
    current_running_sku character varying(100),
    updated_at timestamp without time zone DEFAULT now(),
    department_id uuid
);


--
-- Name: production_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.production_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    order_number character varying(100) NOT NULL,
    sku_id uuid NOT NULL,
    line_id uuid,
    target_quantity numeric(12,2) NOT NULL,
    produced_quantity numeric(12,2) DEFAULT 0.00 NOT NULL,
    scrap_quantity numeric(12,2) DEFAULT 0.00 NOT NULL,
    status character varying(50) DEFAULT 'PLANNED'::character varying NOT NULL,
    priority character varying(50) DEFAULT 'NORMAL'::character varying,
    planned_start timestamp without time zone NOT NULL,
    planned_end timestamp without time zone NOT NULL,
    actual_start timestamp without time zone,
    actual_end timestamp without time zone,
    notes text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    company_id uuid,
    parent_production_order_id uuid,
    order_type character varying(50) DEFAULT 'PROCESSING'::character varying NOT NULL,
    uom character varying(50) DEFAULT 'Units'::character varying NOT NULL,
    created_by uuid,
    bom_id uuid,
    recipe_id uuid,
    recipe character varying(255),
    bom character varying(255),
    aps_schedule_id uuid,
    routing_id uuid,
    routing_code character varying(255),
    CONSTRAINT chk_prod_orders_order_type CHECK (((order_type)::text = ANY (ARRAY[('PROCESSING'::character varying)::text, ('PACKAGING'::character varying)::text])))
);


--
-- Name: promotion_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.promotion_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    name character varying(255) NOT NULL,
    sku_id uuid NOT NULL,
    uplift_percent numeric(5,2) NOT NULL,
    incremental_units numeric(14,2) DEFAULT 0.00,
    start_date timestamp without time zone NOT NULL,
    end_date timestamp without time zone NOT NULL,
    channel character varying(100) DEFAULT 'Wholesale Club Flyer'::character varying,
    status character varying(50) DEFAULT 'SCHEDULED'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_orders (
    id character varying(64) NOT NULL,
    tenant_id uuid,
    po_number character varying(100) NOT NULL,
    supplier_name character varying(255) NOT NULL,
    supplier_code character varying(100),
    order_date character varying(50) NOT NULL,
    delivery_due_date character varying(50) NOT NULL,
    total_amount_usd numeric(12,2) DEFAULT 0,
    items_count integer DEFAULT 1,
    status character varying(50) DEFAULT 'Submitted'::character varying,
    receiving_status character varying(100) DEFAULT 'Pending Dock Arrival'::character varying,
    buyer character varying(255) DEFAULT 'Materials Procurement Lead'::character varying,
    priority character varying(50) DEFAULT 'Standard'::character varying,
    lines jsonb DEFAULT '[]'::jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    supplier_id character varying(64),
    tax_amount numeric(14,2) DEFAULT 0,
    currency character varying(10)
);


--
-- Name: purchase_requisitions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchase_requisitions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    req_number character varying(100) NOT NULL,
    sku_id uuid NOT NULL,
    quantity numeric(14,4) NOT NULL,
    uom character varying(50) NOT NULL,
    vendor_name character varying(255),
    estimated_cost numeric(12,2),
    urgency character varying(50) DEFAULT 'HIGH'::character varying,
    status character varying(50) DEFAULT 'PENDING_APPROVAL'::character varying,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: purchasing_vendors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.purchasing_vendors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    vendor_code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    contact_email character varying(255),
    phone character varying(50),
    rating numeric(3,2) DEFAULT 4.8,
    lead_time_days integer DEFAULT 5,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL
);


--
-- Name: qa_approved_releases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_approved_releases (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    release_code character varying(100) NOT NULL,
    batch_id character varying(100) NOT NULL,
    recipe character varying(255) NOT NULL,
    pallets character varying(150) NOT NULL,
    approved_by character varying(150) NOT NULL,
    release_date character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'APPROVED'::character varying,
    coa_url character varying(255) DEFAULT 'COA-BAT-2026-0888.pdf'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_approved_releases_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_approved_releases_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_approved_releases_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_approved_releases_id_seq OWNED BY public.qa_approved_releases.id;


--
-- Name: qa_audit_trail; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_audit_trail (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    event_code character varying(100) NOT NULL,
    user_name character varying(150) NOT NULL,
    action_text text NOT NULL,
    entity_type character varying(100) NOT NULL,
    entity_id character varying(100) NOT NULL,
    timestamp_str character varying(100) NOT NULL,
    ip_address character varying(100) DEFAULT '192.168.1.104'::character varying,
    verified boolean DEFAULT true,
    hash_sha256 character varying(255) NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_audit_trail_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_audit_trail_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_audit_trail_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_audit_trail_id_seq OWNED BY public.qa_audit_trail.id;


--
-- Name: qa_certifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_certifications (
    id integer NOT NULL,
    tenant_id uuid,
    profile_id integer,
    name character varying(255) NOT NULL,
    issuer character varying(255) NOT NULL,
    valid_until character varying(50) NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying,
    verified_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_certifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_certifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_certifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_certifications_id_seq OWNED BY public.qa_certifications.id;


--
-- Name: qa_disposition_records; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_disposition_records (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    disposition_type character varying(50) NOT NULL,
    batch_id character varying(100) NOT NULL,
    hold_id character varying(100),
    lot_number character varying(100),
    protocol character varying(255),
    instruction_notes text,
    status character varying(50) DEFAULT 'COMPLETED'::character varying,
    authorized_by character varying(150) DEFAULT 'Dr. Rachel Thorne (QA Lead)'::character varying,
    authorized_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_disposition_records_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_disposition_records_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_disposition_records_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_disposition_records_id_seq OWNED BY public.qa_disposition_records.id;


--
-- Name: qa_notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_notifications (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    notif_code character varying(100) NOT NULL,
    title character varying(255) NOT NULL,
    msg text NOT NULL,
    time_str character varying(100) NOT NULL,
    path character varying(255) NOT NULL,
    type character varying(50) DEFAULT 'primary'::character varying,
    badge character varying(50) DEFAULT 'INFO'::character varying,
    is_read boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_notifications_id_seq OWNED BY public.qa_notifications.id;


--
-- Name: qa_profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_profiles (
    id integer NOT NULL,
    tenant_id uuid,
    name character varying(150) DEFAULT 'Dr. Rachel Thorne'::character varying,
    role character varying(150) DEFAULT 'Quality Assurance Lead'::character varying,
    badge_title character varying(150) DEFAULT 'QA SIGNATORY AUTHORITY'::character varying,
    sub_badge character varying(150) DEFAULT 'CCP AUDITOR'::character varying,
    initials character varying(10) DEFAULT 'RT'::character varying,
    signature_pin character varying(100) DEFAULT '9482'::character varying,
    batches_reviewed integer DEFAULT 142,
    holds_issued integer DEFAULT 3,
    approved_releases integer DEFAULT 139,
    compliance_rating character varying(50) DEFAULT '99.4%'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_profiles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_profiles_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_profiles_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_profiles_id_seq OWNED BY public.qa_profiles.id;


--
-- Name: qa_release_queue; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_release_queue (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    request_id character varying(100) NOT NULL,
    batch_number character varying(100) NOT NULL,
    product_name character varying(255) NOT NULL,
    line_name character varying(150) NOT NULL,
    ccp_status character varying(100) DEFAULT '83.5°C (PASS)'::character varying,
    brix_status character varying(100) DEFAULT '11.9°Bx (OK)'::character varying,
    allergen_check character varying(100) DEFAULT 'Allergen Clear (0 ppm)'::character varying,
    preop_check character varying(100) DEFAULT 'PASSED (100% Clean)'::character varying,
    open_deviations character varying(100) DEFAULT '1 Open (DEV-802)'::character varying,
    status character varying(100) DEFAULT 'AWAITING QA SIGN-OFF'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_release_queue_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_release_queue_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_release_queue_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_release_queue_id_seq OWNED BY public.qa_release_queue.id;


--
-- Name: qa_releases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_releases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    disposition character varying(50) NOT NULL,
    disposition_by uuid NOT NULL,
    digital_signature_pin_used boolean DEFAULT true NOT NULL,
    certificate_of_analysis_url text,
    coa_metadata jsonb DEFAULT '{}'::jsonb,
    comments text,
    released_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: qa_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.qa_reports (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    report_code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    date_str character varying(50) NOT NULL,
    category character varying(100) NOT NULL,
    format character varying(50) DEFAULT 'PDF / CSV'::character varying,
    status character varying(50) DEFAULT 'READY'::character varying,
    records_count integer DEFAULT 0,
    generated_by character varying(150) DEFAULT 'System (Automated Daily)'::character varying,
    download_url character varying(255),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: qa_reports_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.qa_reports_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: qa_reports_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.qa_reports_id_seq OWNED BY public.qa_reports.id;


--
-- Name: quality_holds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quality_holds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    lot_number character varying(100) NOT NULL,
    batch_id uuid,
    reason character varying(255) NOT NULL,
    severity character varying(50) DEFAULT 'HIGH'::character varying,
    status character varying(50) DEFAULT 'ACTIVE_HOLD'::character varying NOT NULL,
    hold_by uuid,
    hold_at timestamp without time zone DEFAULT now() NOT NULL,
    released_at timestamp without time zone,
    hold_id character varying(100),
    batch character varying(100),
    held_by_name character varying(150),
    notes text,
    date character varying(50),
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: quality_investigations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quality_investigations (
    id integer NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    inv_number character varying(50) NOT NULL,
    dev_id character varying(50) NOT NULL,
    title character varying(255) NOT NULL,
    finding text DEFAULT ''::text,
    action text DEFAULT ''::text,
    status character varying(50) DEFAULT 'Pending'::character varying,
    lead_investigator character varying(150) DEFAULT 'Dr. Rachel Evans'::character varying,
    target_date character varying(50),
    root_cause_category character varying(100) DEFAULT 'MECHANICAL'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: quality_investigations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.quality_investigations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: quality_investigations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.quality_investigations_id_seq OWNED BY public.quality_investigations.id;


--
-- Name: quality_specs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.quality_specs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    sku_id uuid,
    parameter_name character varying(150),
    target_value numeric(10,3),
    min_tolerance numeric(10,3),
    max_tolerance numeric(10,3),
    uom character varying(50),
    is_ccp boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    range character varying(255),
    ccp character varying(50),
    sku character varying(255),
    criticality character varying(100) DEFAULT 'Quality Spec'::character varying,
    approval_status character varying(50) DEFAULT 'Approved'::character varying,
    revision character varying(20) DEFAULT 'R1'::character varying,
    spec_id character varying(50),
    specification_title character varying(255),
    sku_code character varying(50),
    sku_name character varying(255),
    parameter character varying(255),
    target character varying(50),
    min character varying(50),
    max character varying(50),
    critical_limit character varying(255),
    test_method character varying(255),
    status character varying(50),
    updated_at timestamp without time zone
);


--
-- Name: raw_material_allocations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.raw_material_allocations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    company_id uuid,
    plant_id uuid NOT NULL,
    processing_order_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    lot_id uuid,
    material_name character varying(255),
    sku_code character varying(100),
    required_quantity numeric(14,4) NOT NULL,
    allocated_quantity numeric(14,4) NOT NULL,
    remaining_quantity numeric(14,4) NOT NULL,
    uom character varying(50) DEFAULT 'KG'::character varying NOT NULL,
    status character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: raw_material_consumption; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.raw_material_consumption (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    company_id uuid,
    plant_id uuid NOT NULL,
    processing_order_id uuid NOT NULL,
    raw_material_id uuid NOT NULL,
    inventory_lot_id uuid NOT NULL,
    quantity numeric(14,4) NOT NULL,
    uom character varying(50) NOT NULL,
    consumed_at timestamp with time zone DEFAULT now() NOT NULL,
    inventory_deducted boolean DEFAULT false NOT NULL,
    inventory_deducted_at timestamp with time zone,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: raw_material_reservations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.raw_material_reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    company_id uuid,
    plant_id uuid NOT NULL,
    processing_order_id uuid NOT NULL,
    sku_id uuid NOT NULL,
    lot_id uuid,
    material_name character varying(255),
    sku_code character varying(100),
    required_quantity numeric(14,4) NOT NULL,
    allocated_quantity numeric(14,4) NOT NULL,
    reserved_quantity numeric(14,4) NOT NULL,
    remaining_reservation_quantity numeric(14,4) CONSTRAINT raw_material_reservations_remaining_reservation_quanti_not_null NOT NULL,
    uom character varying(50) DEFAULT 'KG'::character varying NOT NULL,
    status character varying(50) NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    issued_quantity numeric(14,4) DEFAULT 0 NOT NULL
);


--
-- Name: recall_events; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.recall_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    recall_code character varying(100) NOT NULL,
    initiated_by uuid NOT NULL,
    target_lot_number character varying(100) NOT NULL,
    reason character varying(255) NOT NULL,
    scope character varying(100) DEFAULT 'FULL_CHAIN_FORWARD_AND_BACKWARD'::character varying NOT NULL,
    impact_summary jsonb DEFAULT '{}'::jsonb,
    status character varying(50) DEFAULT 'SIMULATION_COMPLETED'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: role_permissions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_permissions (
    role_id uuid NOT NULL,
    permission_id uuid NOT NULL
);


--
-- Name: roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    description text,
    is_system boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: routing_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.routing_steps (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    routing_id uuid NOT NULL,
    sequence integer DEFAULT 10 NOT NULL,
    operation_code character varying(100) NOT NULL,
    operation_name character varying(255) NOT NULL,
    work_center_id uuid,
    std_duration_min numeric(10,2) DEFAULT 15.00,
    setup_duration_min numeric(10,2) DEFAULT 10.00,
    crew_size integer DEFAULT 2,
    is_quality_gate boolean DEFAULT false NOT NULL,
    instructions text,
    created_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: routings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.routings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    routing_code character varying(100) NOT NULL,
    sku_id uuid NOT NULL,
    line_id uuid,
    revision character varying(50) DEFAULT 'R1'::character varying NOT NULL,
    approval_status character varying(50) DEFAULT 'Approved'::character varying NOT NULL,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    std_run_rate_bph integer DEFAULT 12000 NOT NULL,
    setup_duration_min integer DEFAULT 45 NOT NULL,
    expected_yield_pct numeric(5,2) DEFAULT 98.50 NOT NULL,
    effective_from timestamp without time zone,
    effective_to timestamp without time zone,
    notes text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: sanitation_cip_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sanitation_cip_config (
    id integer NOT NULL,
    tenant_id uuid,
    loop character varying(255) NOT NULL,
    protocol character varying(255) NOT NULL,
    operator character varying(255) NOT NULL,
    chemical_wash character varying(255) DEFAULT 'Caustic 2.5% • 81.4°C'::character varying,
    sanitizer character varying(255) DEFAULT 'PAA Sanitizer: 180 ppm Target'::character varying,
    status character varying(64) DEFAULT 'CYCLE IN PROGRESS'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: sanitation_cip_config_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sanitation_cip_config_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sanitation_cip_config_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sanitation_cip_config_id_seq OWNED BY public.sanitation_cip_config.id;


--
-- Name: sanitation_cip_steps; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sanitation_cip_steps (
    id integer NOT NULL,
    tenant_id uuid,
    phase character varying(255) NOT NULL,
    equipment character varying(255) NOT NULL,
    spec text NOT NULL,
    chemical character varying(255) NOT NULL,
    target_value character varying(255) NOT NULL,
    completed boolean,
    log_value text DEFAULT ''::text,
    step_order integer DEFAULT 1,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: sanitation_cip_steps_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.sanitation_cip_steps_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: sanitation_cip_steps_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.sanitation_cip_steps_id_seq OWNED BY public.sanitation_cip_steps.id;


--
-- Name: sanitation_classes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sanitation_classes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    class_id character varying(50),
    sanitation_id character varying(50),
    code character varying(50),
    name character varying(255),
    sanitation_class character varying(255),
    description text,
    duration_min integer DEFAULT 45,
    wash_duration_min integer DEFAULT 45,
    cleaning_method character varying(255),
    cleaning_level character varying(100),
    risk_level character varying(100),
    applicable_products text,
    chemical_agent character varying(255),
    validation_method character varying(255),
    frequency character varying(100),
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    tenant_id uuid
);


--
-- Name: service_risks; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_risks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid,
    risk_code character varying(50) NOT NULL,
    customer character varying(255) NOT NULL,
    order_ref character varying(100),
    risk_title text NOT NULL,
    potential_penalty character varying(255),
    financial_exposure numeric(12,2) DEFAULT 0.00,
    severity character varying(50) DEFAULT 'High Risk'::character varying,
    impact text,
    recommendation text,
    is_mitigated boolean DEFAULT false,
    mitigated_at timestamp without time zone,
    mitigated_by character varying(255),
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: shift_approvals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shift_approvals (
    id character varying(100) NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id character varying(100) DEFAULT 'PLT-01'::character varying,
    approval_code character varying(100),
    type character varying(100) NOT NULL,
    details text NOT NULL,
    status character varying(50) DEFAULT 'PENDING'::character varying,
    requested_by character varying(255) DEFAULT 'Line Operator'::character varying,
    supervisor_comment text,
    proposed_speed numeric,
    created_at timestamp with time zone DEFAULT now(),
    approved_at timestamp with time zone
);


--
-- Name: shift_logs; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shift_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    line_id uuid NOT NULL,
    order_id uuid NOT NULL,
    shift_code character varying(50) NOT NULL,
    operator_id uuid NOT NULL,
    hour_window character varying(50) NOT NULL,
    good_units_produced integer DEFAULT 0 NOT NULL,
    scrap_units_produced integer DEFAULT 0 NOT NULL,
    logged_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: shifts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shifts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(100) NOT NULL,
    start_time character varying(10) NOT NULL,
    end_time character varying(10) NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    line character varying(255) DEFAULT 'Line 1 — High-Speed Bottling'::character varying,
    supervisor character varying(255) DEFAULT 'Operations Supervisor'::character varying,
    planned_headcount integer DEFAULT 1,
    actual_headcount integer DEFAULT 1,
    shift_status character varying(50) DEFAULT 'Scheduled'::character varying,
    operators text[] DEFAULT '{}'::text[],
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: shipment_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.shipment_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    shipment_number character varying(100) NOT NULL,
    customer_name character varying(255) NOT NULL,
    carrier character varying(100) DEFAULT 'Swift Freight Logistics'::character varying,
    tracking_number character varying(100),
    status character varying(50) DEFAULT 'DISPATCHED'::character varying NOT NULL,
    dispatch_date timestamp without time zone DEFAULT now(),
    shipped_lots jsonb DEFAULT '[]'::jsonb,
    order_number character varying(100),
    finished_goods character varying(255),
    batch_lot character varying(100),
    quantity character varying(100),
    destination character varying(255),
    trailer_no character varying(100),
    seal_no character varying(100),
    bol_number character varying(100),
    tracking_milestones jsonb DEFAULT '[]'::jsonb,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now(),
    customer_order_id uuid,
    sku_id uuid,
    pallets numeric(12,2),
    shipped_quantity numeric(14,4),
    uom character varying(50),
    inventory_deducted boolean DEFAULT false,
    inventory_deducted_at timestamp without time zone,
    pallet_count integer
);


--
-- Name: skus; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.skus (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    sku_code character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) NOT NULL,
    family_id uuid,
    uom character varying(50) DEFAULT 'Units'::character varying NOT NULL,
    barcode character varying(100),
    standard_cost numeric(12,4) DEFAULT 0.00,
    shelf_life_days integer DEFAULT 365,
    min_stock_level numeric(12,2) DEFAULT '1000'::numeric,
    max_stock_level numeric(12,2) DEFAULT '50000'::numeric,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    plant_id uuid,
    picking_policy character varying(50) DEFAULT 'FIFO'::character varying,
    description text
);


--
-- Name: spare_consumption; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spare_consumption (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    work_order_id uuid NOT NULL,
    spare_part_id uuid NOT NULL,
    quantity_used integer DEFAULT 1 NOT NULL,
    unit_cost numeric(10,2) NOT NULL,
    consumed_at timestamp without time zone DEFAULT now() NOT NULL,
    asset_id uuid
);


--
-- Name: spare_parts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.spare_parts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    part_number character varying(100) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'MECHANICAL'::character varying NOT NULL,
    current_stock integer DEFAULT 0 NOT NULL,
    min_stock_level integer DEFAULT 5 NOT NULL,
    unit_cost numeric(10,2) DEFAULT 450.00,
    bin_location character varying(50) DEFAULT 'M-BIN-04'::character varying,
    supplier_name character varying(255),
    linked_assets text DEFAULT ''::text
);


--
-- Name: staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    employee_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    designation character varying(100) NOT NULL,
    shift_code character varying(50) DEFAULT 'SHIFT_A'::character varying,
    phone character varying(50),
    is_available boolean DEFAULT true NOT NULL,
    certifications jsonb DEFAULT '[]'::jsonb,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    role character varying(100),
    email character varying(255),
    department character varying(100),
    skill_level character varying(100),
    skills jsonb,
    status character varying(50) DEFAULT 'Active'::character varying,
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: storage_resources; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    resource_id character varying(50),
    resource_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    resource_type character varying(100) DEFAULT 'Selective Pallet Rack'::character varying NOT NULL,
    plant_id character varying(50) DEFAULT 'PLT-01'::character varying,
    plant_name character varying(150) DEFAULT 'Indore Plant'::character varying,
    zone character varying(100) DEFAULT 'General Staging'::character varying,
    capacity_unit character varying(50) DEFAULT 'Pallet Positions'::character varying,
    total_capacity integer DEFAULT 500,
    capacity character varying(100) DEFAULT '500 Pallet Positions'::character varying,
    current_occupancy character varying(100) DEFAULT '0 Pallets (0%)'::character varying,
    temperature_zone character varying(100) DEFAULT 'Ambient (18°C - 24°C)'::character varying,
    status character varying(50) DEFAULT 'Active'::character varying,
    effective_from character varying(50) DEFAULT '2025-01-01'::character varying,
    effective_to character varying(50) DEFAULT '2030-12-31'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: storage_types; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_types (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    type_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'Warehouse Storage'::character varying,
    description text,
    status character varying(50) DEFAULT 'Active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plan_id character varying(100) NOT NULL,
    plan_name character varying(255) NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL,
    billing_cycle character varying(50) DEFAULT 'MONTHLY'::character varying NOT NULL,
    amount numeric(12,2) NOT NULL,
    currency character varying(10) DEFAULT 'INR'::character varying NOT NULL,
    current_period_start timestamp with time zone DEFAULT now() NOT NULL,
    current_period_end timestamp with time zone NOT NULL,
    razorpay_subscription_id character varying(100),
    razorpay_customer_id character varying(100),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: suppliers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suppliers (
    id character varying(64) NOT NULL,
    tenant_id uuid,
    supplier_code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'Raw Material Concentrate'::character varying,
    materials_supplied text,
    status character varying(50) DEFAULT 'Active'::character varying,
    otif_score numeric(5,2) DEFAULT 98.0,
    quality_acceptance_rate numeric(5,2) DEFAULT 99.5,
    avg_lead_time_days numeric(5,2) DEFAULT 4.0,
    risk_rating character varying(50) DEFAULT 'Low Risk'::character varying,
    contact_email character varying(255),
    contact_phone character varying(50),
    last_order character varying(255) DEFAULT 'Pending Initial PO'::character varying,
    open_orders_count integer DEFAULT 0,
    active_contracts_count integer DEFAULT 1,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    contact_person character varying(255)
);


--
-- Name: support_tickets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.support_tickets (
    id character varying(100) NOT NULL,
    tenant_id uuid,
    company_name character varying(255) NOT NULL,
    subject character varying(255) NOT NULL,
    description text,
    status character varying(50) DEFAULT 'Open'::character varying NOT NULL,
    priority character varying(50) DEFAULT 'Medium'::character varying NOT NULL,
    assigned_to character varying(255),
    resolution text,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: system_governance_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.system_governance_reports (
    id character varying(64) NOT NULL,
    tenant_id character varying(64),
    title character varying(255) NOT NULL,
    uptime character varying(50) NOT NULL,
    db_storage character varying(50) NOT NULL,
    api_latency character varying(50) NOT NULL,
    licenses_used integer DEFAULT 13,
    licenses_total integer DEFAULT 100,
    tier character varying(100) DEFAULT 'ENTERPRISE TIER ACTIVE'::character varying,
    edge_health character varying(100) DEFAULT '99.99% HEALTH'::character varying,
    status character varying(50) DEFAULT 'PUBLISHED'::character varying,
    generated_by character varying(128) DEFAULT 'Alexander Vance'::character varying,
    metrics jsonb DEFAULT '{}'::jsonb,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: tenant_modules; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenant_modules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    module_key character varying(100) NOT NULL,
    is_enabled boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: tenants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tenants (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name character varying(255) NOT NULL,
    slug character varying(100) NOT NULL,
    plan character varying(50) DEFAULT 'ENTERPRISE'::character varying NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL,
    settings jsonb DEFAULT '{}'::jsonb,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: uoms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.uoms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) DEFAULT 'Packaging'::character varying,
    type character varying(100) DEFAULT 'Packaging'::character varying,
    base_unit character varying(100) DEFAULT 'EA'::character varying,
    conversion_factor numeric(10,4) DEFAULT 1.0000,
    status character varying(50) DEFAULT 'Active'::character varying,
    created_at timestamp without time zone DEFAULT now(),
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: user_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_invitations (
    id character varying(50) NOT NULL,
    tenant_id uuid,
    email character varying(255) NOT NULL,
    role character varying(255) DEFAULT 'Quality Analyst'::character varying NOT NULL,
    department character varying(255) DEFAULT 'Quality'::character varying,
    invited_by character varying(255) DEFAULT 'Alexander Vance'::character varying,
    sent_date character varying(20) NOT NULL,
    status character varying(50) DEFAULT 'Pending'::character varying NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    plant_id uuid,
    department_id uuid,
    role_id uuid,
    token_hash character varying(128),
    expires_at timestamp without time zone
);


--
-- Name: user_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_roles (
    "userId" uuid NOT NULL,
    "roleId" uuid NOT NULL,
    "plantId" uuid
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    email character varying(255) NOT NULL,
    password_hash character varying(255) NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    phone character varying(50),
    avatar_url text,
    digital_signature_pin_hash character varying(255),
    is_master_admin boolean DEFAULT false NOT NULL,
    status character varying(50) DEFAULT 'ACTIVE'::character varying NOT NULL,
    last_login_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    department character varying(255),
    plant_location character varying(255),
    shift character varying(100),
    plant_id uuid,
    department_id uuid,
    role_id uuid,
    pin_failed_attempts integer DEFAULT 0 NOT NULL,
    pin_locked_until timestamp without time zone
);


--
-- Name: warehouse_locations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouse_locations (
    id character varying(64) NOT NULL,
    tenant_id uuid,
    warehouse character varying(255) NOT NULL,
    zone character varying(255) NOT NULL,
    rack character varying(100) NOT NULL,
    location character varying(100) NOT NULL,
    full_hierarchy character varying(255),
    capacity_pallets integer DEFAULT 40 NOT NULL,
    occupied_pallets integer DEFAULT 0 NOT NULL,
    material character varying(255) DEFAULT 'Unoccupied Available Staging Bay'::character varying,
    material_code character varying(100) DEFAULT 'BIN-EMPTY'::character varying,
    batch_lot character varying(100) DEFAULT 'N/A'::character varying,
    quantity character varying(100) DEFAULT '0 units'::character varying,
    status character varying(50) DEFAULT 'Available'::character varying,
    temp character varying(50) DEFAULT '20.0°C'::character varying,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: warehouses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.warehouses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    type character varying(100) DEFAULT 'RAW_AND_FINISHED'::character varying,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: wms_receiving; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.wms_receiving (
    id character varying(64) NOT NULL,
    tenant_id uuid,
    po_number character varying(100) NOT NULL,
    supplier character varying(255) NOT NULL,
    item character varying(255) NOT NULL,
    qty character varying(100) NOT NULL,
    dock character varying(100) DEFAULT 'Dock Bay 01'::character varying,
    carrier character varying(100) DEFAULT 'Titan Freight Lines'::character varying,
    trailer_no character varying(100),
    temp_check character varying(50) DEFAULT 'Ambient'::character varying,
    bol_number character varying(100),
    status character varying(50) DEFAULT 'Dock Arrived'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: work_centers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_centers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid,
    plant_id uuid,
    code character varying(50) NOT NULL,
    name character varying(255) NOT NULL,
    category character varying(100) NOT NULL,
    capacity_per_hour numeric(10,2) DEFAULT '5000'::numeric,
    hourly_rate numeric(10,2) DEFAULT '1500'::numeric,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    line_id character varying(100),
    line_name character varying(255),
    capacity character varying(100),
    status character varying(50) DEFAULT 'Active'::character varying,
    updated_at timestamp without time zone DEFAULT now()
);


--
-- Name: work_orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.work_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    tenant_id uuid NOT NULL,
    plant_id uuid NOT NULL,
    wo_number character varying(100) NOT NULL,
    asset_id uuid NOT NULL,
    title character varying(255) NOT NULL,
    description text,
    type character varying(50) DEFAULT 'CORRECTIVE'::character varying NOT NULL,
    priority character varying(50) DEFAULT 'HIGH'::character varying NOT NULL,
    status character varying(50) DEFAULT 'OPEN'::character varying NOT NULL,
    assigned_to uuid,
    reported_by uuid,
    failure_code_id uuid,
    estimated_hours numeric(6,2) DEFAULT 2.0,
    actual_hours numeric(6,2) DEFAULT 0.0,
    scheduled_date timestamp without time zone,
    completed_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    updated_at timestamp without time zone DEFAULT now() NOT NULL,
    stage text DEFAULT 'PACKAGING'::text,
    downtime_log_id uuid,
    signed_off_by uuid,
    signed_off_at timestamp without time zone
);


--
-- Name: allergen_audits id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allergen_audits ALTER COLUMN id SET DEFAULT nextval('public.allergen_audits_id_seq'::regclass);


--
-- Name: batch_history id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_history ALTER COLUMN id SET DEFAULT nextval('public.batch_history_id_seq'::regclass);


--
-- Name: batch_quality_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_quality_records ALTER COLUMN id SET DEFAULT nextval('public.batch_quality_records_id_seq'::regclass);


--
-- Name: batch_quality_reviews id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_quality_reviews ALTER COLUMN id SET DEFAULT nextval('public.batch_quality_reviews_id_seq'::regclass);


--
-- Name: cleaning_verifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleaning_verifications ALTER COLUMN id SET DEFAULT nextval('public.cleaning_verifications_id_seq'::regclass);


--
-- Name: line_readiness id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.line_readiness ALTER COLUMN id SET DEFAULT nextval('public.line_readiness_id_seq'::regclass);


--
-- Name: ncrs id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ncrs ALTER COLUMN id SET DEFAULT nextval('public.ncrs_id_seq'::regclass);


--
-- Name: process_checks id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.process_checks ALTER COLUMN id SET DEFAULT nextval('public.process_checks_id_seq'::regclass);


--
-- Name: qa_approved_releases id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_approved_releases ALTER COLUMN id SET DEFAULT nextval('public.qa_approved_releases_id_seq'::regclass);


--
-- Name: qa_audit_trail id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_audit_trail ALTER COLUMN id SET DEFAULT nextval('public.qa_audit_trail_id_seq'::regclass);


--
-- Name: qa_certifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_certifications ALTER COLUMN id SET DEFAULT nextval('public.qa_certifications_id_seq'::regclass);


--
-- Name: qa_disposition_records id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_disposition_records ALTER COLUMN id SET DEFAULT nextval('public.qa_disposition_records_id_seq'::regclass);


--
-- Name: qa_notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_notifications ALTER COLUMN id SET DEFAULT nextval('public.qa_notifications_id_seq'::regclass);


--
-- Name: qa_profiles id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_profiles ALTER COLUMN id SET DEFAULT nextval('public.qa_profiles_id_seq'::regclass);


--
-- Name: qa_release_queue id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_release_queue ALTER COLUMN id SET DEFAULT nextval('public.qa_release_queue_id_seq'::regclass);


--
-- Name: qa_reports id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_reports ALTER COLUMN id SET DEFAULT nextval('public.qa_reports_id_seq'::regclass);


--
-- Name: quality_investigations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_investigations ALTER COLUMN id SET DEFAULT nextval('public.quality_investigations_id_seq'::regclass);


--
-- Name: sanitation_cip_config id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_cip_config ALTER COLUMN id SET DEFAULT nextval('public.sanitation_cip_config_id_seq'::regclass);


--
-- Name: sanitation_cip_steps id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_cip_steps ALTER COLUMN id SET DEFAULT nextval('public.sanitation_cip_steps_id_seq'::regclass);


--
-- Name: allergen_audits allergen_audits_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allergen_audits
    ADD CONSTRAINT allergen_audits_pkey PRIMARY KEY (id);


--
-- Name: allergen_rules allergen_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allergen_rules
    ADD CONSTRAINT allergen_rules_pkey PRIMARY KEY (id);


--
-- Name: aps_schedules aps_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_pkey PRIMARY KEY (id);


--
-- Name: asset_types asset_types_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_types
    ADD CONSTRAINT asset_types_name_key UNIQUE (name);


--
-- Name: asset_types asset_types_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_types
    ADD CONSTRAINT asset_types_pkey PRIMARY KEY (id);


--
-- Name: assets assets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_pkey PRIMARY KEY (id);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);


--
-- Name: batch_history batch_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_history
    ADD CONSTRAINT batch_history_pkey PRIMARY KEY (id);


--
-- Name: batch_quality_records batch_quality_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_quality_records
    ADD CONSTRAINT batch_quality_records_pkey PRIMARY KEY (id);


--
-- Name: batch_quality_reviews batch_quality_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_quality_reviews
    ADD CONSTRAINT batch_quality_reviews_pkey PRIMARY KEY (id);


--
-- Name: batch_steps batch_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_steps
    ADD CONSTRAINT batch_steps_pkey PRIMARY KEY (id);


--
-- Name: batches batches_batch_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_batch_number_unique UNIQUE (batch_number);


--
-- Name: batches batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_pkey PRIMARY KEY (id);


--
-- Name: bom_items bom_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bom_items
    ADD CONSTRAINT bom_items_pkey PRIMARY KEY (id);


--
-- Name: boms boms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boms
    ADD CONSTRAINT boms_pkey PRIMARY KEY (id);


--
-- Name: calibrations calibrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibrations
    ADD CONSTRAINT calibrations_pkey PRIMARY KEY (id);


--
-- Name: capa_records capa_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.capa_records
    ADD CONSTRAINT capa_records_pkey PRIMARY KEY (id);


--
-- Name: ccp_check_revisions ccp_check_revisions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccp_check_revisions
    ADD CONSTRAINT ccp_check_revisions_pkey PRIMARY KEY (id);


--
-- Name: ccp_checks ccp_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccp_checks
    ADD CONSTRAINT ccp_checks_pkey PRIMARY KEY (id);


--
-- Name: changeover_rules changeover_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.changeover_rules
    ADD CONSTRAINT changeover_rules_pkey PRIMARY KEY (id);


--
-- Name: ci_capa_actions ci_capa_actions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_capa_actions
    ADD CONSTRAINT ci_capa_actions_pkey PRIMARY KEY (id);


--
-- Name: ci_capex_projects ci_capex_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_capex_projects
    ADD CONSTRAINT ci_capex_projects_pkey PRIMARY KEY (id);


--
-- Name: ci_ideas ci_ideas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_ideas
    ADD CONSTRAINT ci_ideas_pkey PRIMARY KEY (id);


--
-- Name: ci_losses ci_losses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_losses
    ADD CONSTRAINT ci_losses_pkey PRIMARY KEY (id);


--
-- Name: ci_projects ci_projects_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_projects
    ADD CONSTRAINT ci_projects_pkey PRIMARY KEY (id);


--
-- Name: ci_rca_evidence ci_rca_evidence_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_rca_evidence
    ADD CONSTRAINT ci_rca_evidence_pkey PRIMARY KEY (id);


--
-- Name: ci_rca_hypotheses ci_rca_hypotheses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_rca_hypotheses
    ADD CONSTRAINT ci_rca_hypotheses_pkey PRIMARY KEY (id);


--
-- Name: ci_rca_investigations ci_rca_investigations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_rca_investigations
    ADD CONSTRAINT ci_rca_investigations_pkey PRIMARY KEY (id);


--
-- Name: ci_reliability_records ci_reliability_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_reliability_records
    ADD CONSTRAINT ci_reliability_records_pkey PRIMARY KEY (id);


--
-- Name: ci_standards ci_standards_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_standards
    ADD CONSTRAINT ci_standards_pkey PRIMARY KEY (id);


--
-- Name: ci_verified_solutions ci_verified_solutions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_verified_solutions
    ADD CONSTRAINT ci_verified_solutions_pkey PRIMARY KEY (id);


--
-- Name: cleaning_verifications cleaning_verifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleaning_verifications
    ADD CONSTRAINT cleaning_verifications_pkey PRIMARY KEY (id);


--
-- Name: companies companies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.companies
    ADD CONSTRAINT companies_pkey PRIMARY KEY (id);


--
-- Name: credential_reset_tokens credential_reset_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_reset_tokens
    ADD CONSTRAINT credential_reset_tokens_pkey PRIMARY KEY (id);


--
-- Name: credential_reset_tokens credential_reset_tokens_token_hash_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_reset_tokens
    ADD CONSTRAINT credential_reset_tokens_token_hash_key UNIQUE (token_hash);


--
-- Name: criticality_levels criticality_levels_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.criticality_levels
    ADD CONSTRAINT criticality_levels_name_key UNIQUE (name);


--
-- Name: criticality_levels criticality_levels_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.criticality_levels
    ADD CONSTRAINT criticality_levels_pkey PRIMARY KEY (id);


--
-- Name: customer_orders customer_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_orders
    ADD CONSTRAINT customer_orders_pkey PRIMARY KEY (id);


--
-- Name: demo_requests demo_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.demo_requests
    ADD CONSTRAINT demo_requests_pkey PRIMARY KEY (id);


--
-- Name: departments departments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_pkey PRIMARY KEY (id);


--
-- Name: deviations deviations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.deviations
    ADD CONSTRAINT deviations_pkey PRIMARY KEY (id);


--
-- Name: digital_signatures digital_signatures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digital_signatures
    ADD CONSTRAINT digital_signatures_pkey PRIMARY KEY (id);


--
-- Name: documents documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_pkey PRIMARY KEY (id);


--
-- Name: downtime_logs downtime_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_pkey PRIMARY KEY (id);


--
-- Name: exceptions exceptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_pkey PRIMARY KEY (id);


--
-- Name: executive_risks executive_risks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.executive_risks
    ADD CONSTRAINT executive_risks_pkey PRIMARY KEY (id);


--
-- Name: failure_codes failure_codes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.failure_codes
    ADD CONSTRAINT failure_codes_pkey PRIMARY KEY (id);


--
-- Name: forecasts forecasts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forecasts
    ADD CONSTRAINT forecasts_pkey PRIMARY KEY (id);


--
-- Name: goods_receipts goods_receipts_grn_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goods_receipts
    ADD CONSTRAINT goods_receipts_grn_number_unique UNIQUE (grn_number);


--
-- Name: goods_receipts goods_receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goods_receipts
    ADD CONSTRAINT goods_receipts_pkey PRIMARY KEY (id);


--
-- Name: inventory_lots inventory_lots_lot_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_lot_number_unique UNIQUE (lot_number);


--
-- Name: inventory_lots inventory_lots_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_pkey PRIMARY KEY (id);


--
-- Name: inventory_transactions inventory_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_pkey PRIMARY KEY (id);


--
-- Name: iot_gateways iot_gateways_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.iot_gateways
    ADD CONSTRAINT iot_gateways_pkey PRIMARY KEY (id);


--
-- Name: labour_allocations labour_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.labour_allocations
    ADD CONSTRAINT labour_allocations_pkey PRIMARY KEY (id);


--
-- Name: labour_standards labour_standards_standard_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.labour_standards
    ADD CONSTRAINT labour_standards_standard_id_key UNIQUE (standard_id);


--
-- Name: line_readiness line_readiness_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.line_readiness
    ADD CONSTRAINT line_readiness_pkey PRIMARY KEY (id);


--
-- Name: line_targets line_targets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.line_targets
    ADD CONSTRAINT line_targets_pkey PRIMARY KEY (id);


--
-- Name: location_bins location_bins_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.location_bins
    ADD CONSTRAINT location_bins_pkey PRIMARY KEY (id);


--
-- Name: lot_genealogies lot_genealogies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lot_genealogies
    ADD CONSTRAINT lot_genealogies_pkey PRIMARY KEY (id);


--
-- Name: machine_telemetry machine_telemetry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.machine_telemetry
    ADD CONSTRAINT machine_telemetry_pkey PRIMARY KEY (id);


--
-- Name: maintenance_reports maintenance_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_reports
    ADD CONSTRAINT maintenance_reports_pkey PRIMARY KEY (id);


--
-- Name: maintenance_reports maintenance_reports_report_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_reports
    ADD CONSTRAINT maintenance_reports_report_code_key UNIQUE (report_code);


--
-- Name: mrp_requirements mrp_requirements_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mrp_requirements
    ADD CONSTRAINT mrp_requirements_pkey PRIMARY KEY (id);


--
-- Name: ncrs ncrs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ncrs
    ADD CONSTRAINT ncrs_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: operations operations_operation_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operations
    ADD CONSTRAINT operations_operation_code_key UNIQUE (operation_code);


--
-- Name: operations operations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operations
    ADD CONSTRAINT operations_pkey PRIMARY KEY (id);


--
-- Name: packaging packaging_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.packaging
    ADD CONSTRAINT packaging_pkey PRIMARY KEY (id);


--
-- Name: payment_webhooks payment_webhooks_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_webhooks
    ADD CONSTRAINT payment_webhooks_event_id_key UNIQUE (event_id);


--
-- Name: payment_webhooks payment_webhooks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_webhooks
    ADD CONSTRAINT payment_webhooks_pkey PRIMARY KEY (id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: permissions permissions_code_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_code_unique UNIQUE (code);


--
-- Name: permissions permissions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.permissions
    ADD CONSTRAINT permissions_pkey PRIMARY KEY (id);


--
-- Name: plans plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plans
    ADD CONSTRAINT plans_pkey PRIMARY KEY (id);


--
-- Name: plants plants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plants
    ADD CONSTRAINT plants_pkey PRIMARY KEY (id);


--
-- Name: platform_settings platform_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_settings
    ADD CONSTRAINT platform_settings_pkey PRIMARY KEY (id);


--
-- Name: pm_capacity_plans pm_capacity_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_capacity_plans
    ADD CONSTRAINT pm_capacity_plans_pkey PRIMARY KEY (id);


--
-- Name: pm_exceptions pm_exceptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_exceptions
    ADD CONSTRAINT pm_exceptions_pkey PRIMARY KEY (id);


--
-- Name: pm_hb_logs pm_hb_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_hb_logs
    ADD CONSTRAINT pm_hb_logs_pkey PRIMARY KEY (id);


--
-- Name: pm_machine_telemetry pm_machine_telemetry_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_machine_telemetry
    ADD CONSTRAINT pm_machine_telemetry_pkey PRIMARY KEY (id);


--
-- Name: pm_planning_constraints pm_planning_constraints_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_planning_constraints
    ADD CONSTRAINT pm_planning_constraints_pkey PRIMARY KEY (id);


--
-- Name: pm_production_schedules pm_production_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_production_schedules
    ADD CONSTRAINT pm_production_schedules_pkey PRIMARY KEY (id);


--
-- Name: pm_recovery_plans pm_recovery_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_recovery_plans
    ADD CONSTRAINT pm_recovery_plans_pkey PRIMARY KEY (id);


--
-- Name: pm_schedule_versions pm_schedule_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_schedule_versions
    ADD CONSTRAINT pm_schedule_versions_pkey PRIMARY KEY (id);


--
-- Name: pm_schedules pm_schedules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_schedules
    ADD CONSTRAINT pm_schedules_pkey PRIMARY KEY (id);


--
-- Name: pm_shift_handoffs pm_shift_handoffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_shift_handoffs
    ADD CONSTRAINT pm_shift_handoffs_pkey PRIMARY KEY (id);


--
-- Name: preop_checks preop_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.preop_checks
    ADD CONSTRAINT preop_checks_pkey PRIMARY KEY (id);


--
-- Name: process_checks process_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.process_checks
    ADD CONSTRAINT process_checks_pkey PRIMARY KEY (id);


--
-- Name: product_checks product_checks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_checks
    ADD CONSTRAINT product_checks_pkey PRIMARY KEY (id);


--
-- Name: product_families product_families_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_families
    ADD CONSTRAINT product_families_code_key UNIQUE (code);


--
-- Name: product_families product_families_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_families
    ADD CONSTRAINT product_families_pkey PRIMARY KEY (id);


--
-- Name: production_lines production_lines_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_lines
    ADD CONSTRAINT production_lines_pkey PRIMARY KEY (id);


--
-- Name: production_orders production_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_pkey PRIMARY KEY (id);


--
-- Name: promotion_campaigns promotion_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_campaigns
    ADD CONSTRAINT promotion_campaigns_pkey PRIMARY KEY (id);


--
-- Name: purchase_requisitions purchase_requisitions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requisitions
    ADD CONSTRAINT purchase_requisitions_pkey PRIMARY KEY (id);


--
-- Name: purchasing_vendors purchasing_vendors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchasing_vendors
    ADD CONSTRAINT purchasing_vendors_pkey PRIMARY KEY (id);


--
-- Name: qa_approved_releases qa_approved_releases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_approved_releases
    ADD CONSTRAINT qa_approved_releases_pkey PRIMARY KEY (id);


--
-- Name: qa_audit_trail qa_audit_trail_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_audit_trail
    ADD CONSTRAINT qa_audit_trail_pkey PRIMARY KEY (id);


--
-- Name: qa_certifications qa_certifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_certifications
    ADD CONSTRAINT qa_certifications_pkey PRIMARY KEY (id);


--
-- Name: qa_disposition_records qa_disposition_records_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_disposition_records
    ADD CONSTRAINT qa_disposition_records_pkey PRIMARY KEY (id);


--
-- Name: qa_notifications qa_notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_notifications
    ADD CONSTRAINT qa_notifications_pkey PRIMARY KEY (id);


--
-- Name: qa_profiles qa_profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_profiles
    ADD CONSTRAINT qa_profiles_pkey PRIMARY KEY (id);


--
-- Name: qa_profiles qa_profiles_tenant_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_profiles
    ADD CONSTRAINT qa_profiles_tenant_id_key UNIQUE (tenant_id);


--
-- Name: qa_release_queue qa_release_queue_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_release_queue
    ADD CONSTRAINT qa_release_queue_pkey PRIMARY KEY (id);


--
-- Name: qa_releases qa_releases_batch_id_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_batch_id_unique UNIQUE (batch_id);


--
-- Name: qa_releases qa_releases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_pkey PRIMARY KEY (id);


--
-- Name: qa_reports qa_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_reports
    ADD CONSTRAINT qa_reports_pkey PRIMARY KEY (id);


--
-- Name: quality_holds quality_holds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_holds
    ADD CONSTRAINT quality_holds_pkey PRIMARY KEY (id);


--
-- Name: quality_investigations quality_investigations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_investigations
    ADD CONSTRAINT quality_investigations_pkey PRIMARY KEY (id);


--
-- Name: quality_specs quality_specs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_specs
    ADD CONSTRAINT quality_specs_pkey PRIMARY KEY (id);


--
-- Name: raw_material_allocations raw_material_allocations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_pkey PRIMARY KEY (id);


--
-- Name: raw_material_consumption raw_material_consumption_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_pkey PRIMARY KEY (id);


--
-- Name: raw_material_reservations raw_material_reservations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_pkey PRIMARY KEY (id);


--
-- Name: recall_events recall_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recall_events
    ADD CONSTRAINT recall_events_pkey PRIMARY KEY (id);


--
-- Name: recall_events recall_events_recall_code_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recall_events
    ADD CONSTRAINT recall_events_recall_code_unique UNIQUE (recall_code);


--
-- Name: role_permissions role_permissions_role_id_permission_id_pk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_role_id_permission_id_pk PRIMARY KEY (role_id, permission_id);


--
-- Name: roles roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_pkey PRIMARY KEY (id);


--
-- Name: routing_steps routing_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routing_steps
    ADD CONSTRAINT routing_steps_pkey PRIMARY KEY (id);


--
-- Name: routings routings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routings
    ADD CONSTRAINT routings_pkey PRIMARY KEY (id);


--
-- Name: sanitation_cip_config sanitation_cip_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_cip_config
    ADD CONSTRAINT sanitation_cip_config_pkey PRIMARY KEY (id);


--
-- Name: sanitation_cip_steps sanitation_cip_steps_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_cip_steps
    ADD CONSTRAINT sanitation_cip_steps_pkey PRIMARY KEY (id);


--
-- Name: sanitation_classes sanitation_classes_class_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_classes
    ADD CONSTRAINT sanitation_classes_class_id_key UNIQUE (class_id);


--
-- Name: sanitation_classes sanitation_classes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_classes
    ADD CONSTRAINT sanitation_classes_pkey PRIMARY KEY (id);


--
-- Name: service_risks service_risks_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_risks
    ADD CONSTRAINT service_risks_pkey PRIMARY KEY (id);


--
-- Name: shift_logs shift_logs_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_pkey PRIMARY KEY (id);


--
-- Name: shifts shifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shifts
    ADD CONSTRAINT shifts_pkey PRIMARY KEY (id);


--
-- Name: shipment_orders shipment_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_pkey PRIMARY KEY (id);


--
-- Name: shipment_orders shipment_orders_shipment_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_shipment_number_unique UNIQUE (shipment_number);


--
-- Name: skus skus_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_pkey PRIMARY KEY (id);


--
-- Name: spare_consumption spare_consumption_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_consumption
    ADD CONSTRAINT spare_consumption_pkey PRIMARY KEY (id);


--
-- Name: spare_parts spare_parts_part_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_parts
    ADD CONSTRAINT spare_parts_part_number_unique UNIQUE (part_number);


--
-- Name: spare_parts spare_parts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_parts
    ADD CONSTRAINT spare_parts_pkey PRIMARY KEY (id);


--
-- Name: staff staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);


--
-- Name: subscriptions subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscriptions
    ADD CONSTRAINT subscriptions_pkey PRIMARY KEY (id);


--
-- Name: support_tickets support_tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_tickets
    ADD CONSTRAINT support_tickets_pkey PRIMARY KEY (id);


--
-- Name: tenant_modules tenant_module_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_modules
    ADD CONSTRAINT tenant_module_unique UNIQUE (tenant_id, module_key);


--
-- Name: tenant_modules tenant_modules_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_modules
    ADD CONSTRAINT tenant_modules_pkey PRIMARY KEY (id);


--
-- Name: tenants tenants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);


--
-- Name: tenants tenants_slug_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenants
    ADD CONSTRAINT tenants_slug_unique UNIQUE (slug);


--
-- Name: uoms uoms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.uoms
    ADD CONSTRAINT uoms_pkey PRIMARY KEY (id);


--
-- Name: asset_types uq_asset_types_name; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.asset_types
    ADD CONSTRAINT uq_asset_types_name UNIQUE (name);


--
-- Name: ccp_limits uq_ccp_limits_num; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccp_limits
    ADD CONSTRAINT uq_ccp_limits_num UNIQUE (ccp_number);


--
-- Name: criticality_levels uq_criticality_levels_name; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.criticality_levels
    ADD CONSTRAINT uq_criticality_levels_name UNIQUE (name);


--
-- Name: employee_skills uq_employee_skills_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.employee_skills
    ADD CONSTRAINT uq_employee_skills_id UNIQUE (employee_id);


--
-- Name: labour_standards uq_labour_std_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.labour_standards
    ADD CONSTRAINT uq_labour_std_id UNIQUE (standard_id);


--
-- Name: line_targets uq_line_targets_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.line_targets
    ADD CONSTRAINT uq_line_targets_id UNIQUE (target_id);


--
-- Name: operations uq_operations_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operations
    ADD CONSTRAINT uq_operations_code UNIQUE (operation_code);


--
-- Name: sanitation_classes uq_sanitation_class_id; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_classes
    ADD CONSTRAINT uq_sanitation_class_id UNIQUE (class_id);


--
-- Name: storage_resources uq_storage_res_code; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_resources
    ADD CONSTRAINT uq_storage_res_code UNIQUE (resource_code);


--
-- Name: user_roles user_roles_userId_roleId_pk; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT "user_roles_userId_roleId_pk" PRIMARY KEY ("userId", "roleId");


--
-- Name: users users_email_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_unique UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: warehouses warehouses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_pkey PRIMARY KEY (id);


--
-- Name: work_centers work_centers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_centers
    ADD CONSTRAINT work_centers_pkey PRIMARY KEY (id);


--
-- Name: work_orders work_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_pkey PRIMARY KEY (id);


--
-- Name: work_orders work_orders_wo_number_unique; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_wo_number_unique UNIQUE (wo_number);


--
-- Name: api_keys_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX api_keys_id_uq ON public.api_keys USING btree (id);


--
-- Name: approval_rules_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX approval_rules_id_uq ON public.approval_rules USING btree (id);


--
-- Name: barcode_formats_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX barcode_formats_id_uq ON public.barcode_formats USING btree (id);


--
-- Name: ccp_limits_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ccp_limits_id_uq ON public.ccp_limits USING btree (id);


--
-- Name: data_health_broken_relationships_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_broken_relationships_id_uq ON public.data_health_broken_relationships USING btree (id);


--
-- Name: data_health_duplicates_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_duplicates_id_uq ON public.data_health_duplicates USING btree (id);


--
-- Name: data_health_invalid_references_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_invalid_references_id_uq ON public.data_health_invalid_references USING btree (id);


--
-- Name: data_health_missing_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_missing_id_uq ON public.data_health_missing USING btree (id);


--
-- Name: data_health_remediations_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_remediations_id_uq ON public.data_health_remediations USING btree (id);


--
-- Name: data_health_stale_records_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_health_stale_records_id_uq ON public.data_health_stale_records USING btree (id);


--
-- Name: data_migration_batches_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX data_migration_batches_id_uq ON public.data_migration_batches USING btree (id);


--
-- Name: employee_skills_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX employee_skills_id_uq ON public.employee_skills USING btree (id);


--
-- Name: erp_connector_config_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX erp_connector_config_id_uq ON public.erp_connector_config USING btree (id);


--
-- Name: erp_sync_events_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX erp_sync_events_id_uq ON public.erp_sync_events USING btree (id);


--
-- Name: finished_goods_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX finished_goods_id_uq ON public.finished_goods USING btree (id);


--
-- Name: idx_allergen_audits_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_allergen_audits_tenant ON public.allergen_audits USING btree (tenant_id);


--
-- Name: idx_batch_history_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_history_tenant ON public.batch_history USING btree (tenant_id);


--
-- Name: idx_batch_quality_records_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_quality_records_tenant ON public.batch_quality_records USING btree (tenant_id);


--
-- Name: idx_batch_quality_reviews_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batch_quality_reviews_tenant ON public.batch_quality_reviews USING btree (tenant_id);


--
-- Name: idx_batches_completion; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_batches_completion ON public.batches USING btree (status, completed_at);


--
-- Name: idx_ccp_revisions_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ccp_revisions_batch ON public.ccp_check_revisions USING btree (batch_id);


--
-- Name: idx_ccp_revisions_check; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ccp_revisions_check ON public.ccp_check_revisions USING btree (check_id);


--
-- Name: idx_cleaning_verifications_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleaning_verifications_tenant ON public.cleaning_verifications USING btree (tenant_id);


--
-- Name: idx_inventory_tx_consumption_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_inventory_tx_consumption_unique ON public.inventory_transactions USING btree (actual_consumption_id, type) WHERE (actual_consumption_id IS NOT NULL);


--
-- Name: idx_inventory_tx_lot; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inventory_tx_lot ON public.inventory_transactions USING btree (lot_id);


--
-- Name: idx_inventory_tx_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_inventory_tx_order ON public.inventory_transactions USING btree (processing_order_id);


--
-- Name: idx_inventory_tx_ref_unique; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_inventory_tx_ref_unique ON public.inventory_transactions USING btree (tenant_id, type, reference_type, reference_id) WHERE ((reference_type IS NOT NULL) AND (reference_id IS NOT NULL));


--
-- Name: idx_labour_allocations_line; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_labour_allocations_line ON public.labour_allocations USING btree (line);


--
-- Name: idx_labour_allocations_shift; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_labour_allocations_shift ON public.labour_allocations USING btree (shift);


--
-- Name: idx_line_readiness_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_line_readiness_tenant ON public.line_readiness USING btree (tenant_id);


--
-- Name: idx_ncrs_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ncrs_tenant ON public.ncrs USING btree (tenant_id);


--
-- Name: idx_payments_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_order ON public.payments USING btree (order_id);


--
-- Name: idx_payments_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payments_tenant ON public.payments USING btree (tenant_id);


--
-- Name: idx_plans_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_plans_status ON public.plans USING btree (status);


--
-- Name: idx_preop_checks_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_preop_checks_tenant ON public.preop_checks USING btree (tenant_id);


--
-- Name: idx_process_checks_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_process_checks_tenant ON public.process_checks USING btree (tenant_id);


--
-- Name: idx_prod_orders_aps_schedule_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_aps_schedule_id ON public.production_orders USING btree (aps_schedule_id);


--
-- Name: idx_prod_orders_bom_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_bom_id ON public.production_orders USING btree (bom_id);


--
-- Name: idx_prod_orders_company; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_company ON public.production_orders USING btree (company_id);


--
-- Name: idx_prod_orders_created_by; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_created_by ON public.production_orders USING btree (created_by);


--
-- Name: idx_prod_orders_order_type; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_order_type ON public.production_orders USING btree (order_type);


--
-- Name: idx_prod_orders_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_parent ON public.production_orders USING btree (parent_production_order_id);


--
-- Name: idx_prod_orders_plant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_plant ON public.production_orders USING btree (plant_id);


--
-- Name: idx_prod_orders_routing_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_routing_id ON public.production_orders USING btree (routing_id);


--
-- Name: idx_prod_orders_sku; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_sku ON public.production_orders USING btree (sku_id);


--
-- Name: idx_prod_orders_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_status ON public.production_orders USING btree (status);


--
-- Name: idx_prod_orders_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_prod_orders_tenant ON public.production_orders USING btree (tenant_id);


--
-- Name: idx_prod_orders_tenant_order; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_prod_orders_tenant_order ON public.production_orders USING btree (tenant_id, order_number);


--
-- Name: idx_production_lines_department; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_production_lines_department ON public.production_lines USING btree (department_id);


--
-- Name: idx_qa_approved_releases_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_approved_releases_batch ON public.qa_approved_releases USING btree (batch_id);


--
-- Name: idx_qa_approved_releases_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_approved_releases_tenant ON public.qa_approved_releases USING btree (tenant_id);


--
-- Name: idx_qa_audit_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_audit_entity ON public.qa_audit_trail USING btree (entity_id);


--
-- Name: idx_qa_audit_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_audit_tenant ON public.qa_audit_trail USING btree (tenant_id);


--
-- Name: idx_qa_cert_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_cert_tenant ON public.qa_certifications USING btree (tenant_id);


--
-- Name: idx_qa_disposition_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_disposition_batch ON public.qa_disposition_records USING btree (batch_id);


--
-- Name: idx_qa_disposition_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_disposition_tenant ON public.qa_disposition_records USING btree (tenant_id);


--
-- Name: idx_qa_notif_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_notif_tenant ON public.qa_notifications USING btree (tenant_id);


--
-- Name: idx_qa_release_queue_batch; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_release_queue_batch ON public.qa_release_queue USING btree (batch_number);


--
-- Name: idx_qa_release_queue_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_release_queue_tenant ON public.qa_release_queue USING btree (tenant_id);


--
-- Name: idx_qa_reports_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_qa_reports_tenant ON public.qa_reports USING btree (tenant_id);


--
-- Name: idx_quality_investigations_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_quality_investigations_tenant ON public.quality_investigations USING btree (tenant_id);


--
-- Name: idx_rm_consumption_deducted; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rm_consumption_deducted ON public.raw_material_consumption USING btree (inventory_deducted);


--
-- Name: idx_rm_consumption_lot; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rm_consumption_lot ON public.raw_material_consumption USING btree (inventory_lot_id);


--
-- Name: idx_rm_consumption_material; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rm_consumption_material ON public.raw_material_consumption USING btree (raw_material_id);


--
-- Name: idx_rm_consumption_order; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rm_consumption_order ON public.raw_material_consumption USING btree (processing_order_id);


--
-- Name: idx_routing_steps_routing_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routing_steps_routing_id ON public.routing_steps USING btree (routing_id);


--
-- Name: idx_routing_steps_sequence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routing_steps_sequence ON public.routing_steps USING btree (routing_id, sequence);


--
-- Name: idx_routings_tenant_line; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routings_tenant_line ON public.routings USING btree (tenant_id, line_id);


--
-- Name: idx_routings_tenant_sku; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_routings_tenant_sku ON public.routings USING btree (tenant_id, sku_id);


--
-- Name: idx_sanitation_cip_steps_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_sanitation_cip_steps_tenant ON public.sanitation_cip_steps USING btree (tenant_id);


--
-- Name: idx_subscriptions_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_status ON public.subscriptions USING btree (status);


--
-- Name: idx_subscriptions_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subscriptions_tenant ON public.subscriptions USING btree (tenant_id);


--
-- Name: idx_telemetry_asset_time; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_telemetry_asset_time ON public.machine_telemetry USING btree (asset_code, "timestamp" DESC);


--
-- Name: idx_telemetry_plant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_telemetry_plant ON public.machine_telemetry USING btree (plant_id);


--
-- Name: idx_tenant_modules_key; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tenant_modules_key ON public.tenant_modules USING btree (module_key);


--
-- Name: idx_tenant_modules_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tenant_modules_tenant ON public.tenant_modules USING btree (tenant_id);


--
-- Name: idx_tickets_priority; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tickets_priority ON public.support_tickets USING btree (priority);


--
-- Name: idx_tickets_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tickets_status ON public.support_tickets USING btree (status);


--
-- Name: idx_tickets_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tickets_tenant ON public.support_tickets USING btree (tenant_id);


--
-- Name: idx_user_invitations_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_invitations_email ON public.user_invitations USING btree (email);


--
-- Name: idx_user_invitations_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_invitations_status ON public.user_invitations USING btree (status);


--
-- Name: idx_user_invitations_tenant; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_user_invitations_tenant ON public.user_invitations USING btree (tenant_id);


--
-- Name: idx_webhooks_event_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_webhooks_event_id ON public.payment_webhooks USING btree (event_id);


--
-- Name: labour_standards_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX labour_standards_id_uq ON public.labour_standards USING btree (id);


--
-- Name: lines_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX lines_id_uq ON public.lines USING btree (id);


--
-- Name: purchase_orders_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX purchase_orders_id_uq ON public.purchase_orders USING btree (id);


--
-- Name: shift_approvals_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX shift_approvals_id_uq ON public.shift_approvals USING btree (id);


--
-- Name: storage_resources_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX storage_resources_id_uq ON public.storage_resources USING btree (id);


--
-- Name: storage_types_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX storage_types_id_uq ON public.storage_types USING btree (id);


--
-- Name: suppliers_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX suppliers_id_uq ON public.suppliers USING btree (id);


--
-- Name: system_governance_reports_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX system_governance_reports_id_uq ON public.system_governance_reports USING btree (id);


--
-- Name: uq_production_orders_aps_schedule_active; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_production_orders_aps_schedule_active ON public.production_orders USING btree (tenant_id, aps_schedule_id) WHERE ((aps_schedule_id IS NOT NULL) AND (upper((status)::text) <> 'CANCELLED'::text));


--
-- Name: user_invitations_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX user_invitations_id_uq ON public.user_invitations USING btree (id);


--
-- Name: ux_allergen_rules_tenant_rule; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_allergen_rules_tenant_rule ON public.allergen_rules USING btree (tenant_id, rule_id) WHERE (rule_id IS NOT NULL);


--
-- Name: ux_executive_risks_tenant_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_executive_risks_tenant_code ON public.executive_risks USING btree (tenant_id, risk_code);


--
-- Name: warehouse_locations_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX warehouse_locations_id_uq ON public.warehouse_locations USING btree (id);


--
-- Name: wms_receiving_id_uq; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX wms_receiving_id_uq ON public.wms_receiving USING btree (id);


--
-- Name: audit_logs trg_audit_logs_immutable; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_logs_immutable BEFORE DELETE OR UPDATE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_logs_mutation();


--
-- Name: allergen_rules allergen_rules_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.allergen_rules
    ADD CONSTRAINT allergen_rules_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);


--
-- Name: aps_schedules aps_schedules_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: aps_schedules aps_schedules_line_id_production_lines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_line_id_production_lines_id_fk FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE CASCADE;


--
-- Name: aps_schedules aps_schedules_order_id_customer_orders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_order_id_customer_orders_id_fk FOREIGN KEY (order_id) REFERENCES public.customer_orders(id) ON DELETE SET NULL;


--
-- Name: aps_schedules aps_schedules_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: aps_schedules aps_schedules_shift_id_shifts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_shift_id_shifts_id_fk FOREIGN KEY (shift_id) REFERENCES public.shifts(id) ON DELETE SET NULL;


--
-- Name: aps_schedules aps_schedules_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: aps_schedules aps_schedules_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aps_schedules
    ADD CONSTRAINT aps_schedules_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: assets assets_line_id_production_lines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_line_id_production_lines_id_fk FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE SET NULL;


--
-- Name: assets assets_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: assets assets_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assets
    ADD CONSTRAINT assets_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: audit_logs audit_logs_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: audit_logs audit_logs_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE RESTRICT;


--
-- Name: audit_logs audit_logs_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: batch_steps batch_steps_batch_id_batches_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_steps
    ADD CONSTRAINT batch_steps_batch_id_batches_id_fk FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE CASCADE;


--
-- Name: batch_steps batch_steps_operator_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_steps
    ADD CONSTRAINT batch_steps_operator_id_users_id_fk FOREIGN KEY (operator_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: batch_steps batch_steps_verified_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batch_steps
    ADD CONSTRAINT batch_steps_verified_by_users_id_fk FOREIGN KEY (verified_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: batches batches_completed_by_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_completed_by_user_id_fkey FOREIGN KEY (completed_by_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: batches batches_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: batches batches_production_order_id_production_orders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_production_order_id_production_orders_id_fk FOREIGN KEY (production_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: batches batches_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: batches batches_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.batches
    ADD CONSTRAINT batches_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: bom_items bom_items_bom_id_boms_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bom_items
    ADD CONSTRAINT bom_items_bom_id_boms_id_fk FOREIGN KEY (bom_id) REFERENCES public.boms(id) ON DELETE CASCADE;


--
-- Name: bom_items bom_items_component_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bom_items
    ADD CONSTRAINT bom_items_component_sku_id_skus_id_fk FOREIGN KEY (component_sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: boms boms_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boms
    ADD CONSTRAINT boms_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: boms boms_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.boms
    ADD CONSTRAINT boms_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: calibrations calibrations_asset_id_assets_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibrations
    ADD CONSTRAINT calibrations_asset_id_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE CASCADE;


--
-- Name: calibrations calibrations_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibrations
    ADD CONSTRAINT calibrations_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: calibrations calibrations_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.calibrations
    ADD CONSTRAINT calibrations_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ccp_checks ccp_checks_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccp_checks
    ADD CONSTRAINT ccp_checks_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ccp_checks ccp_checks_verified_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ccp_checks
    ADD CONSTRAINT ccp_checks_verified_by_users_id_fk FOREIGN KEY (verified_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: ci_capa_actions ci_capa_actions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_capa_actions
    ADD CONSTRAINT ci_capa_actions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_capex_projects ci_capex_projects_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_capex_projects
    ADD CONSTRAINT ci_capex_projects_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_ideas ci_ideas_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_ideas
    ADD CONSTRAINT ci_ideas_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: ci_ideas ci_ideas_submitted_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_ideas
    ADD CONSTRAINT ci_ideas_submitted_by_users_id_fk FOREIGN KEY (submitted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: ci_ideas ci_ideas_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_ideas
    ADD CONSTRAINT ci_ideas_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_losses ci_losses_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_losses
    ADD CONSTRAINT ci_losses_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_projects ci_projects_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_projects
    ADD CONSTRAINT ci_projects_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_rca_investigations ci_rca_investigations_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_rca_investigations
    ADD CONSTRAINT ci_rca_investigations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_reliability_records ci_reliability_records_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_reliability_records
    ADD CONSTRAINT ci_reliability_records_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_standards ci_standards_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_standards
    ADD CONSTRAINT ci_standards_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: ci_verified_solutions ci_verified_solutions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ci_verified_solutions
    ADD CONSTRAINT ci_verified_solutions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: credential_reset_tokens credential_reset_tokens_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_reset_tokens
    ADD CONSTRAINT credential_reset_tokens_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: credential_reset_tokens credential_reset_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.credential_reset_tokens
    ADD CONSTRAINT credential_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: customer_orders customer_orders_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_orders
    ADD CONSTRAINT customer_orders_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: customer_orders customer_orders_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_orders
    ADD CONSTRAINT customer_orders_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: customer_orders customer_orders_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.customer_orders
    ADD CONSTRAINT customer_orders_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: departments departments_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.departments
    ADD CONSTRAINT departments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: digital_signatures digital_signatures_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digital_signatures
    ADD CONSTRAINT digital_signatures_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: digital_signatures digital_signatures_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digital_signatures
    ADD CONSTRAINT digital_signatures_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE RESTRICT;


--
-- Name: digital_signatures digital_signatures_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.digital_signatures
    ADD CONSTRAINT digital_signatures_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: documents documents_approved_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_approved_by_users_id_fk FOREIGN KEY (approved_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: documents documents_author_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_author_id_users_id_fk FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: documents documents_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: documents documents_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.documents
    ADD CONSTRAINT documents_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: downtime_logs downtime_logs_asset_id_assets_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_asset_id_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE SET NULL;


--
-- Name: downtime_logs downtime_logs_line_id_production_lines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_line_id_production_lines_id_fk FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE CASCADE;


--
-- Name: downtime_logs downtime_logs_logged_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_logged_by_users_id_fk FOREIGN KEY (logged_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: downtime_logs downtime_logs_order_id_production_orders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_order_id_production_orders_id_fk FOREIGN KEY (order_id) REFERENCES public.production_orders(id) ON DELETE SET NULL;


--
-- Name: downtime_logs downtime_logs_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: downtime_logs downtime_logs_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.downtime_logs
    ADD CONSTRAINT downtime_logs_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: exceptions exceptions_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: exceptions exceptions_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.exceptions
    ADD CONSTRAINT exceptions_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: executive_risks executive_risks_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.executive_risks
    ADD CONSTRAINT executive_risks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: failure_codes failure_codes_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.failure_codes
    ADD CONSTRAINT failure_codes_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: forecasts forecasts_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forecasts
    ADD CONSTRAINT forecasts_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: forecasts forecasts_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forecasts
    ADD CONSTRAINT forecasts_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: forecasts forecasts_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.forecasts
    ADD CONSTRAINT forecasts_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: goods_receipts goods_receipts_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goods_receipts
    ADD CONSTRAINT goods_receipts_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: goods_receipts goods_receipts_received_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goods_receipts
    ADD CONSTRAINT goods_receipts_received_by_users_id_fk FOREIGN KEY (received_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: goods_receipts goods_receipts_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.goods_receipts
    ADD CONSTRAINT goods_receipts_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: inventory_lots inventory_lots_location_bin_id_location_bins_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_location_bin_id_location_bins_id_fk FOREIGN KEY (location_bin_id) REFERENCES public.location_bins(id) ON DELETE SET NULL;


--
-- Name: inventory_lots inventory_lots_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: inventory_lots inventory_lots_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: inventory_lots inventory_lots_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_lots
    ADD CONSTRAINT inventory_lots_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: inventory_transactions inventory_transactions_from_bin_id_location_bins_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_from_bin_id_location_bins_id_fk FOREIGN KEY (from_bin_id) REFERENCES public.location_bins(id) ON DELETE SET NULL;


--
-- Name: inventory_transactions inventory_transactions_lot_id_inventory_lots_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_lot_id_inventory_lots_id_fk FOREIGN KEY (lot_id) REFERENCES public.inventory_lots(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_performed_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_performed_by_users_id_fk FOREIGN KEY (performed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: inventory_transactions inventory_transactions_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_processing_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_processing_order_id_fkey FOREIGN KEY (processing_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: inventory_transactions inventory_transactions_to_bin_id_location_bins_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.inventory_transactions
    ADD CONSTRAINT inventory_transactions_to_bin_id_location_bins_id_fk FOREIGN KEY (to_bin_id) REFERENCES public.location_bins(id) ON DELETE SET NULL;


--
-- Name: iot_gateways iot_gateways_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.iot_gateways
    ADD CONSTRAINT iot_gateways_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: labour_standards labour_standards_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.labour_standards
    ADD CONSTRAINT labour_standards_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);


--
-- Name: location_bins location_bins_warehouse_id_warehouses_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.location_bins
    ADD CONSTRAINT location_bins_warehouse_id_warehouses_id_fk FOREIGN KEY (warehouse_id) REFERENCES public.warehouses(id) ON DELETE CASCADE;


--
-- Name: lot_genealogies lot_genealogies_batch_id_batches_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lot_genealogies
    ADD CONSTRAINT lot_genealogies_batch_id_batches_id_fk FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE SET NULL;


--
-- Name: lot_genealogies lot_genealogies_child_lot_id_inventory_lots_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lot_genealogies
    ADD CONSTRAINT lot_genealogies_child_lot_id_inventory_lots_id_fk FOREIGN KEY (child_lot_id) REFERENCES public.inventory_lots(id) ON DELETE CASCADE;


--
-- Name: lot_genealogies lot_genealogies_parent_lot_id_inventory_lots_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lot_genealogies
    ADD CONSTRAINT lot_genealogies_parent_lot_id_inventory_lots_id_fk FOREIGN KEY (parent_lot_id) REFERENCES public.inventory_lots(id) ON DELETE CASCADE;


--
-- Name: lot_genealogies lot_genealogies_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lot_genealogies
    ADD CONSTRAINT lot_genealogies_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: machine_telemetry machine_telemetry_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.machine_telemetry
    ADD CONSTRAINT machine_telemetry_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: maintenance_reports maintenance_reports_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.maintenance_reports
    ADD CONSTRAINT maintenance_reports_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: mrp_requirements mrp_requirements_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mrp_requirements
    ADD CONSTRAINT mrp_requirements_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: mrp_requirements mrp_requirements_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mrp_requirements
    ADD CONSTRAINT mrp_requirements_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: mrp_requirements mrp_requirements_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.mrp_requirements
    ADD CONSTRAINT mrp_requirements_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: operations operations_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.operations
    ADD CONSTRAINT operations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);


--
-- Name: packaging packaging_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.packaging
    ADD CONSTRAINT packaging_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);


--
-- Name: payments payments_subscription_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_subscription_id_fkey FOREIGN KEY (subscription_id) REFERENCES public.subscriptions(id) ON DELETE SET NULL;


--
-- Name: payments payments_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: plants plants_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.plants
    ADD CONSTRAINT plants_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_capacity_plans pm_capacity_plans_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_capacity_plans
    ADD CONSTRAINT pm_capacity_plans_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_exceptions pm_exceptions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_exceptions
    ADD CONSTRAINT pm_exceptions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_hb_logs pm_hb_logs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_hb_logs
    ADD CONSTRAINT pm_hb_logs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_machine_telemetry pm_machine_telemetry_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_machine_telemetry
    ADD CONSTRAINT pm_machine_telemetry_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_planning_constraints pm_planning_constraints_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_planning_constraints
    ADD CONSTRAINT pm_planning_constraints_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_production_schedules pm_production_schedules_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_production_schedules
    ADD CONSTRAINT pm_production_schedules_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_recovery_plans pm_recovery_plans_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_recovery_plans
    ADD CONSTRAINT pm_recovery_plans_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_schedules pm_schedules_asset_id_assets_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_schedules
    ADD CONSTRAINT pm_schedules_asset_id_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE CASCADE;


--
-- Name: pm_schedules pm_schedules_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_schedules
    ADD CONSTRAINT pm_schedules_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: pm_schedules pm_schedules_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_schedules
    ADD CONSTRAINT pm_schedules_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: pm_shift_handoffs pm_shift_handoffs_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pm_shift_handoffs
    ADD CONSTRAINT pm_shift_handoffs_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: preop_checks preop_checks_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.preop_checks
    ADD CONSTRAINT preop_checks_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE SET NULL;


--
-- Name: preop_checks preop_checks_line_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.preop_checks
    ADD CONSTRAINT preop_checks_line_id_fkey FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE SET NULL;


--
-- Name: preop_checks preop_checks_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.preop_checks
    ADD CONSTRAINT preop_checks_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: preop_checks preop_checks_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.preop_checks
    ADD CONSTRAINT preop_checks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: product_checks product_checks_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_checks
    ADD CONSTRAINT product_checks_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE SET NULL;


--
-- Name: product_checks product_checks_line_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_checks
    ADD CONSTRAINT product_checks_line_id_fkey FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE SET NULL;


--
-- Name: product_checks product_checks_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_checks
    ADD CONSTRAINT product_checks_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: product_checks product_checks_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_checks
    ADD CONSTRAINT product_checks_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: product_families product_families_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_families
    ADD CONSTRAINT product_families_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: product_families product_families_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.product_families
    ADD CONSTRAINT product_families_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: production_lines production_lines_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_lines
    ADD CONSTRAINT production_lines_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE SET NULL;


--
-- Name: production_lines production_lines_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_lines
    ADD CONSTRAINT production_lines_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: production_lines production_lines_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_lines
    ADD CONSTRAINT production_lines_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: production_lines production_lines_work_center_id_work_centers_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_lines
    ADD CONSTRAINT production_lines_work_center_id_work_centers_id_fk FOREIGN KEY (work_center_id) REFERENCES public.work_centers(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_aps_schedule_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_aps_schedule_id_fkey FOREIGN KEY (aps_schedule_id) REFERENCES public.aps_schedules(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_bom_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_bom_id_fkey FOREIGN KEY (bom_id) REFERENCES public.boms(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_line_id_production_lines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_line_id_production_lines_id_fk FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE RESTRICT;


--
-- Name: production_orders production_orders_parent_production_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_parent_production_order_id_fkey FOREIGN KEY (parent_production_order_id) REFERENCES public.production_orders(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: production_orders production_orders_routing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_routing_id_fkey FOREIGN KEY (routing_id) REFERENCES public.routings(id) ON DELETE SET NULL;


--
-- Name: production_orders production_orders_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: production_orders production_orders_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.production_orders
    ADD CONSTRAINT production_orders_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: promotion_campaigns promotion_campaigns_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_campaigns
    ADD CONSTRAINT promotion_campaigns_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: promotion_campaigns promotion_campaigns_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_campaigns
    ADD CONSTRAINT promotion_campaigns_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: promotion_campaigns promotion_campaigns_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.promotion_campaigns
    ADD CONSTRAINT promotion_campaigns_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: purchase_requisitions purchase_requisitions_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requisitions
    ADD CONSTRAINT purchase_requisitions_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: purchase_requisitions purchase_requisitions_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requisitions
    ADD CONSTRAINT purchase_requisitions_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: purchase_requisitions purchase_requisitions_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchase_requisitions
    ADD CONSTRAINT purchase_requisitions_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: purchasing_vendors purchasing_vendors_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.purchasing_vendors
    ADD CONSTRAINT purchasing_vendors_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: qa_certifications qa_certifications_profile_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_certifications
    ADD CONSTRAINT qa_certifications_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.qa_profiles(id) ON DELETE CASCADE;


--
-- Name: qa_releases qa_releases_batch_id_batches_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_batch_id_batches_id_fk FOREIGN KEY (batch_id) REFERENCES public.batches(id) ON DELETE CASCADE;


--
-- Name: qa_releases qa_releases_disposition_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_disposition_by_users_id_fk FOREIGN KEY (disposition_by) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: qa_releases qa_releases_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: qa_releases qa_releases_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.qa_releases
    ADD CONSTRAINT qa_releases_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: quality_specs quality_specs_sku_id_skus_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_specs
    ADD CONSTRAINT quality_specs_sku_id_skus_id_fk FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: quality_specs quality_specs_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.quality_specs
    ADD CONSTRAINT quality_specs_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: raw_material_allocations raw_material_allocations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: raw_material_allocations raw_material_allocations_lot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.inventory_lots(id) ON DELETE SET NULL;


--
-- Name: raw_material_allocations raw_material_allocations_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: raw_material_allocations raw_material_allocations_processing_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_processing_order_id_fkey FOREIGN KEY (processing_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: raw_material_allocations raw_material_allocations_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: raw_material_allocations raw_material_allocations_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_allocations
    ADD CONSTRAINT raw_material_allocations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: raw_material_consumption raw_material_consumption_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: raw_material_consumption raw_material_consumption_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: raw_material_consumption raw_material_consumption_inventory_lot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_inventory_lot_id_fkey FOREIGN KEY (inventory_lot_id) REFERENCES public.inventory_lots(id) ON DELETE CASCADE;


--
-- Name: raw_material_consumption raw_material_consumption_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: raw_material_consumption raw_material_consumption_processing_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_processing_order_id_fkey FOREIGN KEY (processing_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: raw_material_consumption raw_material_consumption_raw_material_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_raw_material_id_fkey FOREIGN KEY (raw_material_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: raw_material_consumption raw_material_consumption_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_consumption
    ADD CONSTRAINT raw_material_consumption_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: raw_material_reservations raw_material_reservations_company_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_company_id_fkey FOREIGN KEY (company_id) REFERENCES public.companies(id) ON DELETE SET NULL;


--
-- Name: raw_material_reservations raw_material_reservations_lot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_lot_id_fkey FOREIGN KEY (lot_id) REFERENCES public.inventory_lots(id) ON DELETE SET NULL;


--
-- Name: raw_material_reservations raw_material_reservations_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: raw_material_reservations raw_material_reservations_processing_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_processing_order_id_fkey FOREIGN KEY (processing_order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: raw_material_reservations raw_material_reservations_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE RESTRICT;


--
-- Name: raw_material_reservations raw_material_reservations_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.raw_material_reservations
    ADD CONSTRAINT raw_material_reservations_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: recall_events recall_events_initiated_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recall_events
    ADD CONSTRAINT recall_events_initiated_by_users_id_fk FOREIGN KEY (initiated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: recall_events recall_events_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recall_events
    ADD CONSTRAINT recall_events_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: recall_events recall_events_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.recall_events
    ADD CONSTRAINT recall_events_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: role_permissions role_permissions_permission_id_permissions_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_permission_id_permissions_id_fk FOREIGN KEY (permission_id) REFERENCES public.permissions(id) ON DELETE CASCADE;


--
-- Name: role_permissions role_permissions_role_id_roles_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_permissions
    ADD CONSTRAINT role_permissions_role_id_roles_id_fk FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: roles roles_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roles
    ADD CONSTRAINT roles_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: routing_steps routing_steps_routing_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routing_steps
    ADD CONSTRAINT routing_steps_routing_id_fkey FOREIGN KEY (routing_id) REFERENCES public.routings(id) ON DELETE CASCADE;


--
-- Name: routing_steps routing_steps_work_center_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routing_steps
    ADD CONSTRAINT routing_steps_work_center_id_fkey FOREIGN KEY (work_center_id) REFERENCES public.work_centers(id) ON DELETE SET NULL;


--
-- Name: routings routings_line_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routings
    ADD CONSTRAINT routings_line_id_fkey FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE SET NULL;


--
-- Name: routings routings_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routings
    ADD CONSTRAINT routings_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: routings routings_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routings
    ADD CONSTRAINT routings_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;


--
-- Name: routings routings_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.routings
    ADD CONSTRAINT routings_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: sanitation_classes sanitation_classes_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sanitation_classes
    ADD CONSTRAINT sanitation_classes_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id);


--
-- Name: shift_logs shift_logs_line_id_production_lines_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_line_id_production_lines_id_fk FOREIGN KEY (line_id) REFERENCES public.production_lines(id) ON DELETE CASCADE;


--
-- Name: shift_logs shift_logs_operator_id_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_operator_id_users_id_fk FOREIGN KEY (operator_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: shift_logs shift_logs_order_id_production_orders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_order_id_production_orders_id_fk FOREIGN KEY (order_id) REFERENCES public.production_orders(id) ON DELETE CASCADE;


--
-- Name: shift_logs shift_logs_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: shift_logs shift_logs_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shift_logs
    ADD CONSTRAINT shift_logs_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: shifts shifts_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shifts
    ADD CONSTRAINT shifts_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: shifts shifts_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shifts
    ADD CONSTRAINT shifts_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: shipment_orders shipment_orders_customer_order_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_customer_order_id_fkey FOREIGN KEY (customer_order_id) REFERENCES public.customer_orders(id) ON DELETE SET NULL;


--
-- Name: shipment_orders shipment_orders_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: shipment_orders shipment_orders_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE SET NULL;


--
-- Name: shipment_orders shipment_orders_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.shipment_orders
    ADD CONSTRAINT shipment_orders_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: skus skus_family_id_product_families_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_family_id_product_families_id_fk FOREIGN KEY (family_id) REFERENCES public.product_families(id) ON DELETE SET NULL;


--
-- Name: skus skus_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: skus skus_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: spare_consumption spare_consumption_spare_part_id_spare_parts_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_consumption
    ADD CONSTRAINT spare_consumption_spare_part_id_spare_parts_id_fk FOREIGN KEY (spare_part_id) REFERENCES public.spare_parts(id) ON DELETE RESTRICT;


--
-- Name: spare_consumption spare_consumption_work_order_id_work_orders_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_consumption
    ADD CONSTRAINT spare_consumption_work_order_id_work_orders_id_fk FOREIGN KEY (work_order_id) REFERENCES public.work_orders(id) ON DELETE CASCADE;


--
-- Name: spare_parts spare_parts_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_parts
    ADD CONSTRAINT spare_parts_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: spare_parts spare_parts_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.spare_parts
    ADD CONSTRAINT spare_parts_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: staff staff_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: staff staff_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: subscriptions subscriptions_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subscriptions
    ADD CONSTRAINT subscriptions_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: support_tickets support_tickets_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.support_tickets
    ADD CONSTRAINT support_tickets_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE SET NULL;


--
-- Name: tenant_modules tenant_modules_tenant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tenant_modules
    ADD CONSTRAINT tenant_modules_tenant_id_fkey FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: user_invitations user_invitations_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_invitations
    ADD CONSTRAINT user_invitations_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE SET NULL;


--
-- Name: user_invitations user_invitations_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_invitations
    ADD CONSTRAINT user_invitations_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: user_invitations user_invitations_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_invitations
    ADD CONSTRAINT user_invitations_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE SET NULL;


--
-- Name: user_roles user_roles_plantId_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT "user_roles_plantId_plants_id_fk" FOREIGN KEY ("plantId") REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_roleId_roles_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT "user_roles_roleId_roles_id_fk" FOREIGN KEY ("roleId") REFERENCES public.roles(id) ON DELETE CASCADE;


--
-- Name: user_roles user_roles_userId_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_roles
    ADD CONSTRAINT "user_roles_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: users users_department_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id) ON DELETE SET NULL;


--
-- Name: users users_plant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_plant_id_fkey FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE SET NULL;


--
-- Name: users users_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_id_fkey FOREIGN KEY (role_id) REFERENCES public.roles(id) ON DELETE SET NULL;


--
-- Name: users users_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: warehouses warehouses_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: warehouses warehouses_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.warehouses
    ADD CONSTRAINT warehouses_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: work_centers work_centers_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_centers
    ADD CONSTRAINT work_centers_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: work_centers work_centers_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_centers
    ADD CONSTRAINT work_centers_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- Name: work_orders work_orders_asset_id_assets_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_asset_id_assets_id_fk FOREIGN KEY (asset_id) REFERENCES public.assets(id) ON DELETE CASCADE;


--
-- Name: work_orders work_orders_assigned_to_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_assigned_to_users_id_fk FOREIGN KEY (assigned_to) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: work_orders work_orders_failure_code_id_failure_codes_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_failure_code_id_failure_codes_id_fk FOREIGN KEY (failure_code_id) REFERENCES public.failure_codes(id) ON DELETE SET NULL;


--
-- Name: work_orders work_orders_plant_id_plants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_plant_id_plants_id_fk FOREIGN KEY (plant_id) REFERENCES public.plants(id) ON DELETE CASCADE;


--
-- Name: work_orders work_orders_reported_by_users_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_reported_by_users_id_fk FOREIGN KEY (reported_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: work_orders work_orders_tenant_id_tenants_id_fk; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.work_orders
    ADD CONSTRAINT work_orders_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES public.tenants(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--


