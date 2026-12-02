import { useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { journeyAction } from "./journey-action";
import { marketClient } from "./market-foundation";
import { rfqDraftFields } from "./rfq-drafts";
import { readMakerShortlist, savedMakersHref } from "./saved-makers";
import { persistProject, projectHref, projectPayload, readProjects, sourcingProjectsHref, type SourcingProject } from "./sourcing-projects";
import { useDemo } from "./store";
import { ProjectDecisionPanel } from "./project-decision-panel";
import type { DecisionMaker } from "./project-quote-decision";
import { DemoBriefPanel, ProjectBriefPanel, useBriefRevisions, useBriefUpdates } from "./project-brief-panel";
import type { Brief as SharedBrief } from "./project-brief";

type SentRfq = Pick<ReturnType<typeof projectPayload>, "title" | "quantity" | "unit" | "destination" | "deadline" | "specifications" | "currency" | "custom"> & {
  id: string;
  journey_threads: DecisionMaker[];
};

async function readSentProject(user: string, submission: string) {
  const client = marketClient!;
  const { data, error } = await client.from("journey_rfqs")
    .select("id,title,specifications,quantity,unit,destination,deadline,currency,custom,journey_threads(id,business_id,invite_state,quote_state,latest_quote,selected_quote,confirmed_quote,sourcing_businesses(name,published,trust_state),journey_orders(id),journey_samples(id))")
    .eq("buyer_id", user).eq("submission", submission).maybeSingle().overrideTypes<SentRfq, { merge: false }>();
  if (error) throw error;
  if (!data) return null;
  const makers = await Promise.all(data.journey_threads.map(async (thread) => {
    const { data: reply, error: replyError } = await client.from("journey_events")
      .select("kind").eq("thread_id", thread.id).eq("recipient_side", "buyer")
      .in("kind", ["Clarification requested", "Quote submitted", "Quote revised"])
      .order("id", { ascending: false }).limit(1).maybeSingle();
    if (replyError) throw replyError;
    const status = thread.invite_state === "declined" ? "Invitation declined"
      : thread.quote_state === "withdrawn" ? "Quote withdrawn"
      : thread.quote_state === "declined" ? "Quote declined"
      : reply?.kind === "Clarification requested" ? "Clarification needed"
      : thread.latest_quote ? "Quote received" : "Request sent";
    return { ...thread, status };
  }));
  return { ...data, makers };
}

export function SourcingProjectWorkspace({ user }: { user?: string }) {
  const [params] = useSearchParams();
  const projectId = params.get("project");
  const demo = useDemo((state) => state.sourcingProjects);
  const saveDemo = useDemo((state) => state.saveSourcingProject);
  const demoMakers = useDemo((state) => state.makerShortlist.entries);
  const [connected, setConnected] = useState(() => user ? readProjects(user) : []);
  const projects = user ? connected : demo;
  const project = projects.find(({ id }) => id === projectId);
  const recovered = useQuery({
    queryKey: ["market", "project-decision-list", user],
    enabled: !!user && !project,
    queryFn: async () => {
      type ProjectRow = { submission: string; title: string; deadline: string | null };
      const client = marketClient!;
      const [decisions, published, drafts] = await Promise.all([
        client.from("journey_project_decisions")
        .select("project_name,journey_rfqs!inner(submission,title,deadline)").eq("buyer_id", user!)
        .order("updated_at", { ascending: false }).overrideTypes<{ project_name: string; journey_rfqs: ProjectRow }[], { merge: false }>(),
        client.from("journey_rfqs").select("submission,title,deadline").eq("buyer_id", user!).eq("brief_managed", true)
          .order("created_at", { ascending: false }).overrideTypes<ProjectRow[], { merge: false }>(),
        client.from("journey_brief_drafts").select("journey_rfqs!inner(submission,title,deadline)").eq("buyer_id", user!)
          .overrideTypes<{ journey_rfqs: ProjectRow }[], { merge: false }>(),
      ]);
      if (decisions.error || published.error || drafts.error) throw decisions.error ?? published.error ?? drafts.error;
      const result = new Map<string, { project_name: string; journey_rfqs: ProjectRow }>();
      for (const rfq of [...published.data, ...drafts.data.map(({ journey_rfqs }) => journey_rfqs)]) {
        result.set(rfq.submission, { project_name: rfq.title, journey_rfqs: rfq });
      }
      for (const item of decisions.data) result.set(item.journey_rfqs.submission, item);
      return [...result.values()];
    },
  });
  const remote = recovered.data?.filter((item) => !projects.some(({ id }) => id === item.journey_rfqs.submission)) ?? [];
  const restored = remote.find((item) => item.journey_rfqs.submission === projectId);
  const shortlist = user ? readMakerShortlist(user).entries : demoMakers;
  function save(project: SourcingProject) {
    if (user) setConnected(persistProject(user, project));
    else saveDemo(project);
  }

  if (projectId) {
    return (
      <div className="market-stack">
        <Link to={sourcingProjectsHref}>All sourcing projects</Link>
        {project || projectId === "new"
          ? <ProjectEditor key={projectId} project={project} user={user} shortlist={shortlist} save={save} />
          : restored && user ? <RecoveredProject user={user} id={projectId} name={restored.project_name} />
          : user && recovered.isPending ? <p role="status">Looking for this project</p>
          : user && recovered.isError ? <button className="outline" onClick={() => void recovered.refetch()}>Retry project lookup</button>
          : <p>Project unavailable in this account and browser.</p>}
      </div>
    );
  }
  return (
    <div className="market-stack">
      <p>Project drafts are saved in this browser{user ? " for this account" : " in Demo Mode"}.</p>
      <div className="actions"><Link className="button" to={projectHref("new")}>New sourcing project</Link></div>
      {user && recovered.isError && <button className="outline" onClick={() => void recovered.refetch()}>Retry connected projects</button>}
      {user && recovered.isPending && <p role="status">Loading connected projects</p>}
      {!projects.length && !remote.length && (!user || recovered.isSuccess) && <p>No sourcing projects yet.</p>}
      {remote.map(({ project_name, journey_rfqs: rfq }) => <article className="record market-stack" key={rfq.submission}>
        <h2>{project_name}</h2><p>{rfq.title}</p>
        {rfq.deadline && <p>Required by {rfq.deadline}</p>}
        <Link to={projectHref(rfq.submission)}>Open project</Link>
      </article>)}
      {projects.map((item) => (
        <article className="record market-stack" key={item.id}>
          <h2>{item.name}</h2>
          <p>{item.fields.title || "Requirement draft"} · {item.makers.length} selected {item.makers.length === 1 ? "maker" : "makers"}</p>
          {item.fields.deadline && <p>Required by {item.fields.deadline}</p>}
        <Link to={projectHref(item.id)}>Open project</Link>
        </article>
      ))}
    </div>
  );
}

function RecoveredProject({ user, id, name }: { user: string; id: string; name: string }) {
  const sent = useQuery({
    queryKey: ["market", "sourcing-project-rfq", user, id],
    queryFn: () => readSentProject(user, id),
    refetchInterval: 10000,
  });
  if (sent.isPending) return <p role="status">Loading project</p>;
  if (sent.isError) return <button className="outline" onClick={() => void sent.refetch()}>Retry project</button>;
  return sent.data ? <SentProject user={user} project={id} name={name} data={sent.data} refresh={() => void sent.refetch()} />
    : <p>Project unavailable in this account.</p>;
}

function ProjectEditor({ project, user, shortlist, save }: {
  project?: SourcingProject;
  user?: string;
  shortlist: { id: string; name: string; sample: boolean }[];
  save: (project: SourcingProject) => void;
}) {
  const [, setParams] = useSearchParams();
  const cache = useQueryClient();
  const [id] = useState(() => project?.id ?? crypto.randomUUID());
  const [selected, setSelected] = useState(() => project?.makers.map(({ id }) => id) ?? []);
  const [review, setReview] = useState<SourcingProject>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const candidates = shortlist.filter(({ sample, id }) => !user || (!sample && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)));
  const candidateIds = candidates.map(({ id }) => id).sort();
  const eligibility = useQuery({
    queryKey: ["market", "project-eligible-makers", user, candidateIds],
    enabled: !!user && !!candidateIds.length,
    queryFn: async () => {
      const { data, error } = await marketClient!.from("sourcing_businesses").select("id,name")
        .in("id", candidateIds).eq("published", true).eq("trust_state", "verified");
      if (error) throw error;
      return data;
    },
  });
  const options = user ? eligibility.data ?? [] : candidates;
  const queryKey = ["market", "sourcing-project-rfq", user, id];
  const sent = useQuery({
    queryKey,
    enabled: !!user && (!!project || pending),
    queryFn: () => readSentProject(user!, id),
    refetchInterval: 10000,
  });
  function collect(form: HTMLFormElement): SourcingProject {
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    if (!name || name.length > 80) throw new Error("Enter a project name up to 80 characters.");
    return {
      id, name, edited: Date.now(), fields: rfqDraftFields(data),
      makers: selected.flatMap((id) => {
        const maker = options.find((item) => item.id === id) ?? project?.makers.find((item) => item.id === id);
        return maker ? [{ id, name: maker.name }] : [];
      }),
    };
  }
  function updateForm(event: FormEvent<HTMLFormElement>, reviewRequested: boolean) {
    event.preventDefault();
    setError("");
    try {
      const next = collect(event.currentTarget);
      if (reviewRequested) {
        projectPayload(next);
        if (next.makers.some(({ id }) => !options.some((item) => item.id === id)))
          throw new Error("Remove unavailable makers before reviewing.");
        setReview(next);
      } else {
        save(next);
        if (!project) setParams({ view: "projects", project: id }, { replace: true });
        else setStatus("Project draft saved.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The project could not be saved.");
    }
  }
  async function send() {
    if (!review || !user || sending.current) return;
    sending.current = true;
    setPending(true);
    setError("");
    try {
      save(review);
      await journeyAction("submit_rfq", { ...projectPayload(review), sharedBrief: true });
      await cache.invalidateQueries({ queryKey: ["market"] });
      if (!project) setParams({ view: "projects", project: id }, { replace: true });
    } catch (cause) {
      await sent.refetch();
      setError(cause instanceof Error ? cause.message : "The send could not be confirmed. Retry this project to check or send the same request.");
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  if (sent.data && user) return <SentProject project={id} user={user} name={project?.name ?? review?.name ?? "Sourcing project"} data={sent.data} refresh={() => void sent.refetch()} />;
  if (user && project && sent.isPending) return <p role="status">Checking project status</p>;
  if (user && sent.isError) return <p role="alert">Project status could not be loaded. <button className="outline" onClick={() => void sent.refetch()}>Retry status</button></p>;
  const fields = project?.fields ?? {};
  let demoBrief: SharedBrief | undefined;
  if (!user && project) {
    try { demoBrief = projectPayload(project); } catch { /* A partial draft has no illustrative published brief. */ }
  }
  return (
    <div className="market-stack">
      <h2>{project?.name ?? "New sourcing project"}</h2>
      {project && <p>Saved draft · {new Date(project.edited).toLocaleString()}</p>}
      {!user && <p>Demo Mode lets you save and review a project. Live RFQs and supplier replies require a connected account.</p>}
      <form className="journey-form" onChange={() => { setReview(undefined); setStatus(""); setError(""); }}
        onSubmit={(event) => updateForm(event, (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") !== "draft")}>
        <fieldset disabled={pending} className="market-stack">
          <legend>Project brief</legend>
          <label>Project name<input name="name" required maxLength={80} defaultValue={project?.name} /></label>
          <label>Requirement title<input name="title" required minLength={3} maxLength={120} defaultValue={fields.title} /></label>
          <label>Specifications<textarea name="specifications" maxLength={3000} defaultValue={fields.specifications} /></label>
          <div className="market-grid">
            <label>Quantity<input type="number" name="quantity" min={1} max={1000000} required defaultValue={fields.quantity} /></label>
            <label>Unit<select name="unit" defaultValue={fields.unit || "units"}><option>units</option><option>sets</option><option>pairs</option></select></label>
            <label>Sample quantity<input type="number" name="sampleQuantity" min={1} max={1000000} defaultValue={fields.sampleQuantity} /></label>
            <label>Delivery destination<input name="destination" required minLength={2} maxLength={120} defaultValue={fields.destination} /></label>
            <label>Required by<input type="date" name="deadline" defaultValue={fields.deadline} /></label>
            <label>Currency code<input name="currency" defaultValue={fields.currency || "INR"} required pattern="[A-Za-z]{3}" /></label>
          </div>
          <label><input type="checkbox" name="custom" defaultChecked={fields.custom === "on"} /> Custom production required</label>
        </fieldset>
        <fieldset className="market-stack" disabled={pending}>
          <legend>Choose up to three saved makers</legend>
          <Link to={savedMakersHref}>Open Saved Makers</Link>
          {user && candidateIds.length > 0 && eligibility.isPending && <p role="status">Checking maker availability</p>}
          {eligibility.isError && <button type="button" className="outline" onClick={() => void eligibility.refetch()}>Retry maker availability</button>}
          {options.length === 0 && <p>Save eligible makers to choose them for this project.</p>}
          {[...options, ...(project?.makers.filter(({ id }) => selected.includes(id) && !options.some((item) => item.id === id)) ?? [])].map((maker) => (
            <label key={maker.id} className="journey-choice">
              <input type="checkbox" checked={selected.includes(maker.id)} disabled={!selected.includes(maker.id) && selected.length >= 3}
                onChange={() => setSelected((current) => current.includes(maker.id) ? current.filter((id) => id !== maker.id) : [...current, maker.id])} />
              {maker.name}{!options.some(({ id }) => id === maker.id) && " · unavailable"}
            </label>
          ))}
          <p>{selected.length} of 3 selected</p>
        </fieldset>
        <div className="actions">
          <button className="outline" value="draft" formNoValidate disabled={pending}>Save project draft</button>
          <button className="button" value="review" disabled={pending}>Review RFQ</button>
        </div>
      </form>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {review && <section className="record market-stack" aria-label="Project RFQ review">
        <h3>Review shared RFQ</h3>
        <p>Recipients: {review.makers.map(({ name }) => name).join(", ")}</p>
        <Brief data={projectPayload(review)} />
        {user && <button type="button" className="button" onClick={() => void send()} disabled={pending}>{pending ? "Sending RFQ…" : "Confirm and send RFQ"}</button>}
      </section>}
      {demoBrief && <DemoBriefPanel project={id} initial={demoBrief} />}
    </div>
  );
}

function Brief({ data }: { data: Pick<ReturnType<typeof projectPayload>, "title" | "quantity" | "unit" | "destination" | "deadline" | "specifications" | "currency" | "custom"> }) {
  return <dl>
    <div><dt>Requirement</dt><dd>{data.title}</dd></div>
    <div><dt>Quantity</dt><dd>{data.quantity} {data.unit}</dd></div>
    <div><dt>Delivery</dt><dd>{data.destination}{data.deadline && " · " + data.deadline}</dd></div>
    <div><dt>Currency</dt><dd>{data.currency}</dd></div>
    <div><dt>Custom production</dt><dd>{data.custom ? "Required" : "Optional"}</dd></div>
    {data.specifications && <div><dt>Specifications</dt><dd className="journey-message">{data.specifications}</dd></div>}
  </dl>;
}

function SentProject({ project, user, name, data, refresh }: { project: string; user: string; name: string; data: NonNullable<Awaited<ReturnType<typeof readSentProject>>>; refresh: () => void }) {
  const [params] = useSearchParams();
  const revisions = useBriefRevisions(data.id, user);
  const current = revisions.data?.[0];
  const updates = useBriefUpdates(user, current?.id);
  const first = data.makers[0];
  const locked = data.makers.find((maker) => maker.selected_quote || maker.confirmed_quote || maker.journey_orders || maker.journey_samples?.length);
  const quoteIds = data.makers.flatMap((maker) => maker.latest_quote ? [maker.latest_quote] : []);
  const quotes = useQuery({
    queryKey: ["market", "project-brief-maker-quotes", user, quoteIds],
    enabled: !!quoteIds.length,
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_quote_revisions").select("id,revision,brief_revision_id,expires_at").in("id", quoteIds);
      if (error) throw error;
      return data;
    },
  });
  return (
    <section className="record market-stack" aria-label="Project supplier replies">
      <h2>{name}</h2>
      <Brief data={data} />
      {revisions.isError && <button className="outline" onClick={() => void revisions.refetch()}>Retry brief history</button>}
      {current && <ProjectBriefPanel user={user} project={project} rfq={data.id} revisions={revisions.data!}
        locked={!!locked} conversation={locked && "/account/journey?" + new URLSearchParams({ thread: locked.id, project })} />}
      <h3>Maker replies</h3>
      {current && <h4>Maker Responses to Brief v{current.version}</h4>}
      {data.makers.map((maker) => (
        <article className="record market-stack" key={maker.id}>
          <h4>{maker.sourcing_businesses?.name ?? "Maker"}</h4>
          <p>{maker.status}</p>
            {current && <p>{updates.data?.find(({ thread_id }) => thread_id === maker.id)?.acknowledged_at
              ? "Acknowledged v" + current.version + " · " + new Date(updates.data.find(({ thread_id }) => thread_id === maker.id)!.acknowledged_at!).toLocaleString()
              : updates.data?.some(({ thread_id }) => thread_id === maker.id) ? "Update sent · Awaiting acknowledgement"
              : updates.isSuccess ? maker.invite_state === "declined" ? "Invitation declined" : "Awaiting acknowledgement" : "Checking acknowledgement"}</p>}
            {quotes.data?.filter(({ id }) => id === maker.latest_quote).map((quote) => <p key={quote.id}>
              Quote revision {quote.revision} · Based on brief v{revisions.data?.find(({ id }) => id === quote.brief_revision_id)?.version ?? "–"}
              {current && (quote.brief_revision_id !== current.id ? " · Updated quote needed"
                : Date.parse(quote.expires_at) <= Date.now() ? " · Quote expired"
                : ["withdrawn", "declined"].includes(maker.quote_state) ? " · Quote unavailable" : " · Quote updated")}
              {" · Valid until " + new Date(quote.expires_at).toLocaleString()}
            </p>)}
            <Link to={"/account/journey?" + new URLSearchParams({ thread: maker.id, project })}>Open conversation</Link>
        </article>
      ))}
      <div className="actions">
        {first && <Link className="button" to={"/account/journey?" + new URLSearchParams({ rfq: data.id, thread: first.id, compare: "1", project })}>Compare supplier quotes</Link>}
        <button className="outline" onClick={() => {
          refresh();
          void revisions.refetch();
          if (current) void updates.refetch();
          if (quoteIds.length) void quotes.refetch();
        }}>Refresh replies</button>
      </div>
      {current && <ProjectDecisionPanel user={user} project={project} name={name} makers={data.makers} requirement={data} pick={params.get("pick")} currentBrief={current.id} />}
    </section>
  );
}
