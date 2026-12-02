import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { marketClient } from "./market-foundation";
import { useMarketMutation } from "./market-account";
import { requestedSample } from "./craft-brief";
import { briefDifferences, briefFromForm, briefNotes, type Brief, type BriefRevision, type BriefUpdate } from "./project-brief";
import { useDemo } from "./store";

export function useBriefRevisions(rfq: string, user: string) {
  return useQuery({
    queryKey: ["market", "brief-revisions", rfq, user],
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_brief_revisions").select("id,version,brief,published_at")
        .eq("rfq_id", rfq).order("version", { ascending: false }).overrideTypes<BriefRevision[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    refetchInterval: 10000,
  });
}

export function useBriefUpdates(user: string, revision?: string, thread?: string) {
  return useQuery({
    queryKey: ["market", "brief-updates", user, revision, thread],
    enabled: !!revision,
    queryFn: async () => {
      let query = marketClient!.from("journey_brief_updates").select("thread_id,sent_at,acknowledged_at").eq("revision_id", revision!);
      if (thread) query = query.eq("thread_id", thread);
      const { data, error } = await query.overrideTypes<BriefUpdate[], { merge: false }>();
      if (error) throw error;
      return data;
    },
    refetchInterval: 10000,
  });
}

async function briefAction(command: string, payload: Record<string, unknown>) {
  const { error } = await marketClient!.rpc("project_brief_action", { command, payload });
  if (error) throw new Error(error.message);
}

export function BriefDiff({ current, proposed, heading }: { current: BriefRevision; proposed: Brief; heading: string }) {
  return <div className="market-stack">
    <div className="market-grid"><strong>Published brief v{current.version}</strong><strong>{heading}</strong></div>
    {briefDifferences(current.brief, proposed).map((row) => <div className="record market-stack" key={row.label}>
      <h4>{row.label} · {row.status}</h4>
      <div className="market-grid">
        <p className="journey-message"><strong>Before</strong><br />{row.old || "None"}</p>
        <p className="journey-message"><strong>After</strong><br />{row.next || "None"}</p>
      </div>
    </div>)}
  </div>;
}

export function ProjectBriefPanel({ project, rfq, revisions, locked, conversation, user }: {
  project: string; rfq: string; revisions: BriefRevision[]; locked: boolean; conversation?: string; user: string;
}) {
  const cache = useQueryClient();
  const mutation = useMarketMutation();
  const [edit, setEdit] = useState<{ brief: Brief; base: number }>();
  const [review, setReview] = useState<{ brief: Brief; base: number; key: string }>();
  const [validation, setValidation] = useState("");
  const current = revisions[0];
  const draft = useQuery({
    queryKey: ["market", "brief-draft", rfq, user],
    queryFn: async () => {
      const { data, error } = await marketClient!.from("journey_brief_drafts").select("brief,base_version")
        .eq("rfq_id", rfq).maybeSingle().overrideTypes<{ brief: Brief; base_version: number }, { merge: false }>();
      if (error) throw error;
      return data;
    },
  });
  if (!current) return null;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const save = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "save";
    try {
      const proposed = briefFromForm(new FormData(event.currentTarget));
      const base = edit?.base ?? current.version;
      setValidation("");
      setEdit({ brief: proposed, base });
      if (save) {
        void mutation.run(() => briefAction("save", { project, version: base, brief: proposed }),
          "Revision draft saved privately. Makers have not been notified.");
        return;
      }
      if (briefDifferences(current.brief, proposed).every(({ status }) => status === "Unchanged")) {
        setValidation("Make a change before publishing a revision.");
        return;
      }
      setReview({ brief: proposed, base, key: crypto.randomUUID() });
    } catch (error) { setValidation((error as Error).message); }
  }
  function publish() {
    if (!review) return;
    void mutation.run(async () => {
      try {
        await briefAction("publish", { project, version: review.base, requestKey: review.key, brief: review.brief });
        setEdit(undefined);
        setReview(undefined);
      } catch (error) {
        await cache.invalidateQueries({ queryKey: ["market", "brief-revisions", rfq] });
        throw error;
      }
    }, "Brief revision published.");
  }
  function discard() {
    void mutation.run(async () => {
      await briefAction("discard", { project });
      setEdit(undefined);
      setReview(undefined);
      setValidation("");
    }, "Revision draft discarded.");
  }
  return <section className="record market-stack" aria-label="Project Brief">
    <h3>Project Brief</h3>
    <p>Current brief v{current.version} · Published {new Date(current.published_at).toLocaleString()}</p>
    <details><summary>Brief history</summary>
      {revisions.map((revision) => <details key={revision.id}><summary>Brief v{revision.version} · {new Date(revision.published_at).toLocaleString()}</summary>
        <BriefSnapshot brief={revision.brief} />
      </details>)}
    </details>
    {locked && <p>This project already has agreed sample or order terms. Continue changes through the existing supplier conversation and quotation revision process. {conversation && <Link to={conversation}>Open conversation</Link>}</p>}
    {!locked && !edit && <>
      {draft.isError && <button className="outline" onClick={() => void draft.refetch()}>Retry private draft</button>}
      <button className="outline" disabled={!draft.isSuccess} onClick={() => setEdit(draft.data
        ? { brief: draft.data.brief, base: draft.data.base_version } : { brief: current.brief, base: current.version })}>
        {draft.data ? "Resume Brief Revision" : "Edit Project Brief"}
      </button>
    </>}
    {!locked && edit && !review && <form className="journey-form" onSubmit={submit}>
      <BriefFields brief={edit.brief} />
      <div className="actions">
        <button className="outline" value="save" disabled={mutation.pending}>Save Revision Draft</button>
        <button className="button" value="review" disabled={mutation.pending}>Review Brief Changes</button>
        <button type="button" className="outline" onClick={discard} disabled={mutation.pending}>Discard Draft</button>
      </div>
    </form>}
    {!locked && review && <section className="record market-stack" aria-label="Review Brief Changes">
      <h4>Review Brief Changes</h4>
      <p>Existing makers will receive this update. Older quotations may need to be updated.</p>
      <BriefDiff current={current} proposed={review.brief} heading={"Proposed brief v" + (current.version + 1)} />
      {review.base !== current.version && <p role="status">A newer brief was published. Your proposed changes are preserved. Review the differences before continuing.</p>}
      <div className="actions">
        <button className="outline" onClick={() => setReview(undefined)} disabled={mutation.pending}>Back to Editing</button>
        <button className="outline" onClick={discard} disabled={mutation.pending}>Discard Draft</button>
        {review.base === current.version
          ? <button className="button" onClick={publish} disabled={mutation.pending}>Publish Revision</button>
          : <>
            <button className="outline" disabled={mutation.pending} onClick={publish}>Retry Original Publication</button>
            <button className="outline" disabled={mutation.pending} onClick={() => setReview({ ...review, base: current.version, key: crypto.randomUUID() })}>Review Against Current Brief</button>
          </>}
      </div>
    </section>}
    {validation && <p role="alert">{validation}</p>}
    {mutation.feedback}
  </section>;
}

function BriefSnapshot({ brief }: { brief: Brief }) {
  return <dl>
    {briefDifferences(brief, brief).map(({ label, old }) => <div key={label}><dt>{label}</dt><dd className="journey-message">{old || "None"}</dd></div>)}
  </dl>;
}

export function BriefFields({ brief }: { brief: Brief }) {
  return <>
    <label>Requirement title<input name="title" defaultValue={brief.title} required minLength={3} maxLength={120} /></label>
    <label>Specifications<textarea aria-label="Specifications" name="specifications" defaultValue={briefNotes(brief)} maxLength={3000} /></label>
    <div className="market-grid">
      <label>Quantity<input type="number" name="quantity" min={1} max={1000000} required defaultValue={brief.quantity} /></label>
      <label>Unit<select name="unit" defaultValue={brief.unit}><option>units</option><option>sets</option><option>pairs</option></select></label>
      <label>Sample quantity<input type="number" name="sample" min={1} max={1000000} defaultValue={requestedSample(brief.specifications)} /></label>
      <label>Delivery destination<input name="destination" defaultValue={brief.destination} required minLength={2} maxLength={120} /></label>
      <label>Required by<input type="date" name="deadline" defaultValue={brief.deadline ?? ""} /></label>
      <label>Currency code<input name="currency" defaultValue={brief.currency} required pattern="[A-Za-z]{3}" /></label>
    </div>
    <label><input type="checkbox" name="custom" defaultChecked={brief.custom} /> Custom production required</label>
  </>;
}

export function ConversationBrief({ revisions, thread, seller, managed, acknowledged }: {
  revisions: BriefRevision[]; thread: string; seller: boolean; managed: boolean; acknowledged?: string | null;
}) {
  const mutation = useMarketMutation();
  const [current, previous] = revisions;
  if (!current || (!managed && current.version === 1)) return null;
  return <section className="record market-stack" aria-label="Shared project brief">
    <h3>{current.version > 1 ? "Buyer Updated the Project Brief" : "Project Brief"}</h3>
    <p>Brief v{current.version} · {acknowledged ? "Acknowledged " + new Date(acknowledged).toLocaleString() : "Awaiting acknowledgement"}</p>
    <details><summary>View Latest Brief</summary><BriefSnapshot brief={current.brief} /></details>
    {previous && <details><summary>Compare with Previous Brief</summary><BriefDiff current={previous} proposed={current.brief} heading={"Published brief v" + current.version} /></details>}
    {seller && !acknowledged && <button className="button" disabled={mutation.pending}
      onClick={() => void mutation.run(() => briefAction("acknowledge", { thread, revision: current.id }), "Brief acknowledged.")}>
      Acknowledge Brief v{current.version}
    </button>}
    {mutation.feedback}
  </section>;
}

export function DemoBriefPanel({ project, initial }: { project: string; initial: Brief }) {
  const saved = useDemo((state) => state.demoBriefRevisions[project]);
  const save = useDemo((state) => state.saveDemoBriefRevisions);
  const [baseline] = useState<BriefRevision>(() => ({ id: project, version: 1, brief: initial, published_at: new Date().toISOString() }));
  const [editing, setEditing] = useState(false);
  const [proposed, setProposed] = useState<Brief>();
  const [notice, setNotice] = useState("");
  const versions = saved ?? [baseline];
  const current = versions[0];
  return <section className="record market-stack" aria-label="Illustrative project brief">
    <h3>Illustrative Project Brief</h3>
    <p>Demo Mode · Brief v{current.version}. Changes stay in this browser. No suppliers are contacted.</p>
    {saved && <details><summary>Illustrative brief history</summary>
      {saved.map((revision) => <details key={revision.id}><summary>Brief v{revision.version}</summary><BriefSnapshot brief={revision.brief} /></details>)}
    </details>}
    {!editing && !proposed && <button className="outline" onClick={() => { setEditing(true); setNotice(""); }}>Edit Illustrative Brief</button>}
    {editing && <form className="journey-form" onSubmit={(event) => {
      event.preventDefault();
      try {
        const brief = briefFromForm(new FormData(event.currentTarget));
        if (briefDifferences(current.brief, brief).every(({ status }) => status === "Unchanged")) {
          setNotice("Make a change before reviewing.");
          return;
        }
        setProposed(brief);
        setEditing(false);
        setNotice("");
      } catch (error) { setNotice((error as Error).message); }
    }}>
      <BriefFields brief={proposed ?? current.brief} />
      <button className="button">Review Illustrative Changes</button>
    </form>}
    {!editing && proposed && <>
      <BriefDiff current={current} proposed={proposed} heading={"Illustrative brief v" + (current.version + 1)} />
      <div className="actions">
        <button className="outline" onClick={() => setEditing(true)}>Back to Editing</button>
        <button className="button" onClick={() => {
          save(project, [{ id: crypto.randomUUID(), version: current.version + 1, brief: proposed, published_at: new Date().toISOString() }, ...versions]);
          setProposed(undefined);
          setNotice("Illustrative revision saved.");
        }}>Save Illustrative Revision</button>
      </div>
    </>}
    {notice && <p role="status">{notice}</p>}
  </section>;
}
