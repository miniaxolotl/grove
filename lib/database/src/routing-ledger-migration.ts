import type { Knex } from "knex";

export const routingLedger = {
  name: "20261130_055_routing_ledger",
  async up(db: Knex) {
    await db.raw(`
      CREATE TABLE routing_control (
        singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
        provider_keys jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(provider_keys)='object'
          AND provider_keys-'deepinfra'-'minimax'='{}'::jsonb
          AND coalesce(jsonb_typeof(provider_keys->'deepinfra')='string' AND provider_keys->>'deepinfra' ~ '^[a-f0-9]{64}$',true)
          AND coalesce(jsonb_typeof(provider_keys->'minimax')='string' AND provider_keys->>'minimax' ~ '^[a-f0-9]{64}$',true)),
        daily_micros bigint NOT NULL DEFAULT 0 CHECK(daily_micros BETWEEN 0 AND 1000000000000),
        account_daily_micros bigint NOT NULL DEFAULT 0 CHECK(account_daily_micros BETWEEN 0 AND 1000000000000)
      );
      INSERT INTO routing_control DEFAULT VALUES;
      GRANT SELECT ON routing_control TO grove_runtime,grove_worker;
      GRANT UPDATE ON routing_control TO grove_runtime;
      CREATE TABLE routing_policy_revisions (
        configuration_version integer PRIMARY KEY CHECK(configuration_version>0),
        actor_fingerprint text NOT NULL CHECK(actor_fingerprint ~ '^[a-f0-9]{64}$'),
        policy jsonb NOT NULL CHECK(jsonb_typeof(policy)='object' AND octet_length(policy::text)<=16384),
        created_at timestamptz NOT NULL DEFAULT now()
      );
      ALTER TABLE routing_policy_revisions ENABLE ROW LEVEL SECURITY;
      GRANT INSERT ON routing_policy_revisions TO grove_runtime;
      CREATE POLICY installation_writer ON routing_policy_revisions FOR INSERT TO grove_runtime WITH CHECK(true);
      CREATE TABLE routing_operations (
        account_id uuid NOT NULL REFERENCES accounts(id), key text NOT NULL CHECK(key ~ '^[a-f0-9]{64}$'),
        snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=65536),
        max_attempts smallint NOT NULL CHECK(max_attempts BETWEEN 1 AND 4),
        max_quality_escalations smallint NOT NULL CHECK(max_quality_escalations BETWEEN 0 AND 1),
        max_budget_micros bigint NOT NULL CHECK(max_budget_micros BETWEEN 1 AND 1000000000),
        max_account_daily_micros bigint NOT NULL CHECK(max_account_daily_micros BETWEEN 1 AND 1000000000000),
        max_installation_daily_micros bigint NOT NULL CHECK(max_installation_daily_micros BETWEEN 1 AND 1000000000000),
        deadline timestamptz NOT NULL, epoch bigint NOT NULL,
        state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','uncertain','stopped')),
        created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(account_id,key),
        CHECK(deadline>created_at AND deadline<=created_at+interval '180 seconds')
      );
      CREATE TABLE routing_attempts (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), account_id uuid NOT NULL,
        operation_key text NOT NULL,
        stage text NOT NULL CHECK(stage IN ('title_tags','summary','ask_planner','ask_answer','document_organization','write_preview')),
        complexity text NOT NULL CHECK(complexity IN ('simple','standard','complex')),
        candidate text NOT NULL CHECK(candidate IN ('llama-3.1-8b','hy4-flash','inkling-2-mini','minimax-m3.1-flash')),
        provider_key text NOT NULL CHECK(provider_key ~ '^[a-f0-9]{64}$'),
        input_hash text NOT NULL CHECK(input_hash ~ '^[a-f0-9]{64}$'),
        effort text NOT NULL CHECK(effort IN ('omit','none','low','medium','high','xhigh','max')),
        requested_effort text NOT NULL CHECK(requested_effort IN ('omit','none','low','medium','high','xhigh','max')),
        reserved_input_tokens integer NOT NULL CHECK(reserved_input_tokens BETWEEN 0 AND 1048576),
        max_output_tokens integer NOT NULL CHECK(max_output_tokens BETWEEN 256 AND 16384),
        reason text NOT NULL CHECK(reason IN ('primary','quality_exception','capability_exception','provider_fallback')),
        quality boolean NOT NULL, reserved_micros bigint NOT NULL CHECK(reserved_micros BETWEEN 1 AND 1000000000),
        cost_micros bigint CHECK(cost_micros BETWEEN 0 AND 1000000000000),
        input_tokens bigint CHECK(input_tokens BETWEEN 0 AND 9007199254740991),
        output_tokens bigint CHECK(output_tokens BETWEEN 0 AND 9007199254740991),
        reasoning_tokens bigint CHECK(reasoning_tokens BETWEEN 0 AND 9007199254740991),
        outcome text NOT NULL DEFAULT 'reserved' CHECK(outcome IN ('reserved','succeeded','rejected','failed','uncertain')),
        error_code text CHECK(error_code ~ '^[a-z_]{1,64}$'),
        lease_id uuid NOT NULL DEFAULT gen_random_uuid(), lease_until timestamptz NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
        FOREIGN KEY(account_id,operation_key) REFERENCES routing_operations(account_id,key)
      );
      CREATE INDEX routing_attempt_operation ON routing_attempts(account_id,operation_key);
      CREATE INDEX routing_attempt_daily ON routing_attempts(created_at,account_id);
      ALTER TABLE routing_operations ENABLE ROW LEVEL SECURITY;
      ALTER TABLE routing_operations FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON routing_operations USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      ALTER TABLE routing_attempts ENABLE ROW LEVEL SECURITY;
      ALTER TABLE routing_attempts FORCE ROW LEVEL SECURITY;
      CREATE POLICY tenant ON routing_attempts USING(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid)
        WITH CHECK(account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid);
      GRANT SELECT,INSERT ON routing_operations TO grove_runtime,grove_worker;
      GRANT SELECT ON routing_attempts TO grove_runtime,grove_worker;
      GRANT DELETE ON routing_operations,routing_attempts TO grove_worker;
      CREATE TABLE routing_usage (
        day date NOT NULL, scope text NOT NULL CHECK(scope IN ('account','installation')),
        key text NOT NULL, micros bigint NOT NULL CHECK(micros>=0), PRIMARY KEY(day,scope,key)
      );
      ALTER TABLE routing_usage ENABLE ROW LEVEL SECURITY;
      CREATE TABLE routing_circuits (
        provider_key text NOT NULL CHECK(provider_key ~ '^[a-f0-9]{64}$'), endpoint text NOT NULL,
        retry_at timestamptz NOT NULL, probe_id uuid, probe_until timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(provider_key,endpoint)
      );
      -- Global credential health/spend is not tenant-readable. Only scoped admission
      -- functions may inspect it; no prompts, provider bodies or credentials are stored.
      ALTER TABLE routing_circuits ENABLE ROW LEVEL SECURITY;

      CREATE FUNCTION grove_routing_healthy(domain text, model text) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
        SELECT NULLIF(current_setting('grove.account_id',true),'') IS NOT NULL
          AND EXISTS(SELECT 1 FROM routing_control WHERE singleton AND enabled
            AND provider_keys->>(CASE WHEN model='minimax-m3.1-flash' THEN 'minimax' ELSE 'deepinfra' END)=domain)
          AND NOT EXISTS(
          SELECT 1 FROM routing_circuits WHERE provider_key=domain AND endpoint IN ('*',model)
            AND (retry_at>now() OR probe_until>now()))
      $$;

      CREATE FUNCTION grove_routing_expire(operation text) RETURNS boolean
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE owner_id uuid:=NULLIF(current_setting('grove.account_id',true),'')::uuid; changed integer;
      BEGIN
        PERFORM pg_advisory_xact_lock(68142055);
        UPDATE routing_attempts SET outcome='uncertain',finished_at=now()
          WHERE account_id=owner_id AND operation_key=operation AND outcome='reserved' AND lease_until<=now();
        GET DIAGNOSTICS changed=ROW_COUNT;
        IF changed>0 THEN UPDATE routing_operations SET state='uncertain' WHERE account_id=owner_id AND key=operation; END IF;
        RETURN changed>0;
      END $$;

      CREATE FUNCTION grove_routing_reserve(operation text,spec jsonb) RETURNS jsonb
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE owner_id uuid:=NULLIF(current_setting('grove.account_id',true),'')::uuid;
        op routing_operations; a routing_attempts; circuit routing_circuits; control routing_control;
        charge bigint:=(spec->>'reserveMicros')::bigint; spent bigint; count_attempts integer; quality_count integer;
        today timestamptz:=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
      BEGIN
        PERFORM pg_advisory_xact_lock(68142055);
        SELECT * INTO control FROM routing_control WHERE singleton FOR SHARE;
        IF NOT control.enabled THEN RETURN jsonb_build_object('error','routing_stopped'); END IF;
        IF control.provider_keys->>(CASE WHEN spec->>'candidate'='minimax-m3.1-flash' THEN 'minimax' ELSE 'deepinfra' END) IS DISTINCT FROM spec->>'providerKey'
          THEN RETURN jsonb_build_object('error','routing_credential_revoked'); END IF;
        IF NOT EXISTS(SELECT 1 FROM accounts WHERE id=owner_id AND status='active' AND NOT admin_suspended)
          THEN RETURN jsonb_build_object('error','routing_account_unavailable'); END IF;
        SELECT * INTO op FROM routing_operations WHERE account_id=owner_id AND key=operation FOR UPDATE;
        IF NOT FOUND THEN RETURN jsonb_build_object('error','routing_operation_missing'); END IF;
        IF op.state<>'open' THEN RETURN jsonb_build_object('error',CASE WHEN op.state='uncertain' THEN 'routing_uncertain' ELSE 'routing_stopped' END); END IF;
        IF grove_routing_expire(operation) THEN
          RETURN jsonb_build_object('error','routing_uncertain');
        END IF;
        IF op.deadline<=now() THEN RETURN jsonb_build_object('error','routing_deadline'); END IF;
        IF op.epoch<>(SELECT epoch FROM processing_control WHERE singleton) THEN RETURN jsonb_build_object('error','routing_stopped'); END IF;
        IF EXISTS(SELECT 1 FROM routing_attempts WHERE account_id=owner_id AND operation_key=operation AND outcome='reserved')
          THEN RETURN jsonb_build_object('error','routing_busy'); END IF;
        IF EXISTS(SELECT 1 FROM routing_attempts WHERE account_id=owner_id AND operation_key=operation AND stage=spec->>'stage' AND input_hash<>spec->>'inputHash')
          THEN RETURN jsonb_build_object('error','routing_input_changed'); END IF;
        IF EXISTS(SELECT 1 FROM routing_attempts WHERE account_id=owner_id AND operation_key=operation AND stage=spec->>'stage' AND outcome='succeeded')
          THEN RETURN jsonb_build_object('error','routing_reconciliation_required'); END IF;
        SELECT count(*),count(*) FILTER(WHERE quality),coalesce(sum(coalesce(cost_micros,reserved_micros)),0)
          INTO count_attempts,quality_count,spent FROM routing_attempts WHERE account_id=owner_id AND operation_key=operation;
        IF count_attempts>=op.max_attempts THEN RETURN jsonb_build_object('error','routing_attempt_limit'); END IF;
        IF (spec->>'quality')::boolean AND quality_count>=op.max_quality_escalations THEN RETURN jsonb_build_object('error','routing_quality_limit'); END IF;
        IF charge IS NULL OR charge<1 OR spent+charge>op.max_budget_micros THEN RETURN jsonb_build_object('error','routing_budget'); END IF;
        SELECT micros INTO spent FROM routing_usage WHERE day=(today AT TIME ZONE 'UTC')::date AND scope='account' AND key=owner_id::text;
        IF coalesce(spent,0)+charge>least(op.max_account_daily_micros,control.account_daily_micros) THEN RETURN jsonb_build_object('error','routing_account_budget'); END IF;
        SELECT micros INTO spent FROM routing_usage WHERE day=(today AT TIME ZONE 'UTC')::date AND scope='installation' AND key='all';
        IF coalesce(spent,0)+charge>least(op.max_installation_daily_micros,control.daily_micros) THEN RETURN jsonb_build_object('error','routing_installation_budget'); END IF;
        FOR circuit IN SELECT * FROM routing_circuits WHERE provider_key=spec->>'providerKey' AND endpoint IN ('*',spec->>'candidate') FOR UPDATE LOOP
          IF circuit.retry_at>now() OR circuit.probe_until>now() THEN RETURN jsonb_build_object('error','routing_circuit_open'); END IF;
        END LOOP;
        INSERT INTO routing_attempts(account_id,operation_key,stage,complexity,candidate,provider_key,input_hash,effort,requested_effort,reserved_input_tokens,max_output_tokens,reason,quality,reserved_micros,lease_until)
          VALUES(owner_id,operation,spec->>'stage',spec->>'complexity',spec->>'candidate',spec->>'providerKey',spec->>'inputHash',spec->>'effort',spec->>'requestedEffort',(spec->>'reservedInputTokens')::integer,(spec->>'maxOutputTokens')::integer,
            spec->>'reason',(spec->>'quality')::boolean,charge,op.deadline) RETURNING * INTO a;
        UPDATE routing_circuits SET probe_id=a.lease_id,probe_until=a.lease_until WHERE provider_key=a.provider_key AND endpoint IN ('*',a.candidate);
        INSERT INTO routing_usage(day,scope,key,micros) VALUES
          ((today AT TIME ZONE 'UTC')::date,'account',owner_id::text,charge),((today AT TIME ZONE 'UTC')::date,'installation','all',charge)
          ON CONFLICT(day,scope,key) DO UPDATE SET micros=routing_usage.micros+excluded.micros;
        RETURN jsonb_build_object('id',a.id,'leaseId',a.lease_id);
      END $$;

      CREATE FUNCTION grove_routing_settle(wanted uuid,token uuid,result jsonb) RETURNS boolean
        LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
      DECLARE a routing_attempts; target text; retry_time timestamptz; delta bigint; publication_allowed boolean; control routing_control;
      BEGIN
        IF result IS NULL OR jsonb_typeof(result)<>'object' OR
          coalesce(result->>'outcome','') NOT IN ('succeeded','rejected','failed','uncertain') OR
          (result->>'outcome'='uncertain' AND result->>'costMicros' IS NOT NULL) OR
          (result->>'outcome'='rejected' AND (result->>'costMicros')::bigint IS DISTINCT FROM 0)
          THEN RAISE EXCEPTION 'invalid routing settlement' USING ERRCODE='22023'; END IF;
        PERFORM pg_advisory_xact_lock(68142055);
        SELECT * INTO a FROM routing_attempts WHERE id=wanted AND lease_id=token AND outcome='reserved'
          AND account_id=NULLIF(current_setting('grove.account_id',true),'')::uuid FOR UPDATE;
        IF NOT FOUND THEN RETURN false; END IF;
        IF a.lease_until<=now() THEN
          UPDATE routing_attempts SET outcome='uncertain',finished_at=now() WHERE id=a.id;
          UPDATE routing_operations SET state='uncertain' WHERE account_id=a.account_id AND key=a.operation_key;
          RETURN false;
        END IF;
        SELECT * INTO control FROM routing_control WHERE singleton FOR SHARE;
        publication_allowed:=control.enabled AND
          control.provider_keys->>(CASE WHEN a.candidate='minimax-m3.1-flash' THEN 'minimax' ELSE 'deepinfra' END)=a.provider_key AND
          EXISTS(SELECT 1 FROM accounts WHERE id=a.account_id AND status='active' AND NOT admin_suspended) AND
          EXISTS(SELECT 1 FROM routing_operations o JOIN processing_control p ON p.singleton AND p.epoch=o.epoch
            WHERE o.account_id=a.account_id AND o.key=a.operation_key);
        IF NOT coalesce(publication_allowed,false) THEN
          UPDATE routing_operations SET state='stopped' WHERE account_id=a.account_id AND key=a.operation_key;
          IF result->>'outcome'='succeeded' THEN result:=result||jsonb_build_object('outcome','failed','errorCode','routing_stopped'); END IF;
        END IF;
        UPDATE routing_attempts SET outcome=result->>'outcome',cost_micros=(result->>'costMicros')::bigint,
          input_tokens=(result->'usage'->>'inputTokens')::bigint,output_tokens=(result->'usage'->>'outputTokens')::bigint,
          reasoning_tokens=(result->'usage'->>'reasoningTokens')::bigint,error_code=result->>'errorCode',finished_at=now() WHERE id=a.id;
        delta:=coalesce((result->>'costMicros')::bigint,a.reserved_micros)-a.reserved_micros;
        UPDATE routing_usage SET micros=micros+delta WHERE day=(a.created_at AT TIME ZONE 'UTC')::date
          AND ((scope='installation' AND key='all') OR (scope='account' AND key=a.account_id::text));
        IF result->>'outcome'='uncertain' THEN
          UPDATE routing_operations SET state='uncertain' WHERE account_id=a.account_id AND key=a.operation_key;
        ELSIF (result->>'costMicros')::bigint>a.reserved_micros THEN
          UPDATE routing_operations SET state='stopped' WHERE account_id=a.account_id AND key=a.operation_key;
        END IF;
        IF result->>'outcome'='succeeded' THEN
          DELETE FROM routing_circuits WHERE provider_key=a.provider_key AND endpoint IN ('*',a.candidate)
            AND (probe_id=token OR updated_at<=a.created_at);
        ELSIF result->'failure'->>'scope' IN ('provider','endpoint') THEN
          target:=CASE WHEN result->'failure'->>'scope'='provider' THEN '*' ELSE a.candidate END;
          retry_time:=CASE WHEN result->>'errorCode' IN ('provider_credit_exhausted','provider_authentication') THEN 'infinity'::timestamptz
            ELSE now()+make_interval(secs=>greatest(1,least(3600,coalesce((result->'failure'->>'retryAfterMs')::numeric/1000,30)))::double precision) END;
          INSERT INTO routing_circuits(provider_key,endpoint,retry_at) VALUES(a.provider_key,target,retry_time)
            ON CONFLICT(provider_key,endpoint) DO UPDATE SET retry_at=greatest(routing_circuits.retry_at,excluded.retry_at),probe_id=NULL,probe_until=NULL,updated_at=now();
        END IF;
        RETURN coalesce(publication_allowed,false);
      END $$;
      REVOKE ALL ON FUNCTION grove_routing_healthy(text,text),grove_routing_expire(text),grove_routing_reserve(text,jsonb),grove_routing_settle(uuid,uuid,jsonb) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION grove_routing_healthy(text,text),grove_routing_expire(text),grove_routing_reserve(text,jsonb),grove_routing_settle(uuid,uuid,jsonb) TO grove_runtime,grove_worker;
    `);
  },
  async down() {
    throw new Error("Use a forward migration");
  },
};
