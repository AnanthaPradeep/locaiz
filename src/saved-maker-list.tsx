import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { marketClient } from "./market-foundation";
import { useMarketSession } from "./market-account";
import { useDemo } from "./store";
import { sourcingProjectsHref } from "./sourcing-projects";
import { emptyShortlist, readMakerShortlist, saveMaker, savedMakersHref, updateMakerShortlist, type MakerShortlist, type MakerToSave } from "./saved-makers";

function useShortlist(user?: string) {
  const demo = useDemo((state) => state.makerShortlist);
  const updateDemo = useDemo((state) => state.updateMakerShortlist);
  const cache = useQueryClient();
  const queryKey = ["saved-makers", user];
  const connected = useQuery({
    queryKey,
    queryFn: () => readMakerShortlist(user!),
    enabled: !!marketClient && !!user,
    staleTime: Infinity,
  });
  const [error, setError] = useState("");
  function update(operation: (value: MakerShortlist) => MakerShortlist) {
    try {
      if (!marketClient) updateDemo(operation);
      else if (user) cache.setQueryData(queryKey, updateMakerShortlist(user, operation));
      setError("");
    } catch {
      setError("The shortlist could not be saved in this browser.");
    }
  }
  return { value: marketClient ? connected.data ?? emptyShortlist : demo, update, error: error || (connected.isError ? "The shortlist could not be opened in this browser." : ""), loading: !!marketClient && connected.isPending };
}

export function SaveMakerButton({ maker, card = false }: { maker: MakerToSave; card?: boolean }) {
  const session = useMarketSession();
  const { value, update, error, loading } = useShortlist(session?.user.id);
  const saved = value.entries.some(({ id }) => id === maker.id);
  const className = card ? "outline card-control" : "outline";
  if (marketClient && session === null) return <Link className={className} to={savedMakersHref}>Sign in to save maker</Link>;
  return (
    <>
      <button type="button" className={className} aria-pressed={saved} disabled={loading || saved}
        onClick={() => update((current) => saveMaker(current, maker))}>{saved ? "Maker saved" : "Save maker"}</button>
      {error && <span role="alert">{error}</span>}
    </>
  );
}

const answer = (value?: boolean) => value === undefined ? "Ask maker" : value ? "Yes" : "No";
const details: [string, (maker: MakerToSave) => string][] = [
  ["Location", (maker) => maker.location || "Ask maker"],
  ["Craft or speciality", (maker) => maker.craft || "Ask maker"],
  ["Minimum order", (maker) => maker.minimum?.toString() || "Ask maker"],
  ["Custom orders", (maker) => answer(maker.custom)],
  ["Pickup offered", (maker) => answer(maker.pickup)],
];

export function SavedMakerList({ user }: { user?: string }) {
  const { value, update, error, loading } = useShortlist(user);
  const [state, setState] = useState("");
  const [craft, setCraft] = useState("");
  const [type, setType] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const entries = value.entries;
  const compared = entries.filter(({ id }) => selected.includes(id));
  const visible = entries.filter((maker) => (!state || maker.state === state) && (!craft || maker.craft === craft) && (!type || maker.types.includes(type)));
  const options = (values: (string | undefined)[]) => [...new Set(values.filter(Boolean))].sort().map((item) => <option key={item}>{item}</option>);
  if (loading) return <p role="status">Loading saved makers</p>;
  return (
    <div className="market-stack">
      <p>{marketClient ? "Your shortlist and notes are saved for this account in this browser." : "Demo Mode. Your shortlist and notes are saved in this browser."} Order terms should be confirmed with the maker.</p>
      <Link to={sourcingProjectsHref}>Open Sourcing Projects</Link>
      {error && <p role="alert">{error}</p>}
      <form className="filterbar" onSubmit={(event) => {
        event.preventDefault();
        const name = String(new FormData(event.currentTarget).get("shortlist") || "").trim();
        if (name) update((current) => ({ ...current, name }));
      }}>
        <label>Shortlist name<input name="shortlist" defaultValue={value.name} required maxLength={80} /></label>
        <button className="outline">Save shortlist name</button>
      </form>
      <h2>{value.name}</h2>
      <div className="filterbar">
        <label>State<select aria-label="State" value={state} onChange={(event) => setState(event.target.value)}><option value="">All states</option>{options(entries.map((maker) => maker.state))}</select></label>
        <label>Craft<select aria-label="Craft" value={craft} onChange={(event) => setCraft(event.target.value)}><option value="">All crafts</option>{options(entries.map((maker) => maker.craft))}</select></label>
        <label>Supplier type<select aria-label="Supplier type" value={type} onChange={(event) => setType(event.target.value)}><option value="">All types</option>{options(entries.flatMap((maker) => maker.types))}</select></label>
      </div>
      {!entries.length && <p>No saved makers yet. <Link to="/sourcing">Browse Global Atlas</Link></p>}
      {!!entries.length && !visible.length && <p>No saved makers match these filters. <button type="button" className="outline" onClick={() => { setState(""); setCraft(""); setType(""); }}>Clear filters</button></p>}
      {!!entries.length && <p role="status">{compared.length} of 3 makers selected for comparison</p>}
      <div className="market-grid">
        {visible.map((maker) => {
          const checked = compared.some(({ id }) => id === maker.id);
          return (
            <article className="record market-stack" key={maker.id}>
              <h3><Link to={maker.profile}>{maker.name}</Link></h3>
              {maker.sample && <p>Sample maker · Illustrative order terms</p>}
              <p>{[maker.location, maker.craft, ...maker.types].filter(Boolean).join(" · ")}</p>
              <label className="check"><input type="checkbox" checked={checked} disabled={!checked && compared.length >= 3}
                onChange={() => setSelected((current) => checked ? current.filter((id) => id !== maker.id) : [...current, maker.id])} /> Compare {maker.name}</label>
              <form className="market-stack" onSubmit={(event) => {
                event.preventDefault();
                const note = String(new FormData(event.currentTarget).get("note") || "").trim();
                update((current) => ({ ...current, entries: current.entries.map((entry) => entry.id === maker.id ? { ...entry, note } : entry) }));
              }}>
                <label>Private note<textarea name="note" defaultValue={maker.note} maxLength={1000} rows={2} /></label>
                <button className="outline">Save note</button>
              </form>
              <div className="actions">
                {maker.rfq && <Link className="button" to={maker.rfq}>Start RFQ</Link>}
                <button type="button" className="outline" onClick={() => {
                  update((current) => ({ ...current, entries: current.entries.filter(({ id }) => id !== maker.id) }));
                  setSelected((current) => current.filter((id) => id !== maker.id));
                }}>Remove maker</button>
              </div>
            </article>
          );
        })}
      </div>
      {compared.length > 0 && (
        <section className="record market-stack" aria-label="Maker comparison">
          <h2>Maker comparison</h2>
          <div className="market-grid">
            {compared.map((maker) => (
              <article key={maker.id}>
                <h3>{maker.name}</h3>
                {maker.sample && <p>Sample maker</p>}
                <dl>{details.map(([label, read]) => <div key={label}><dt>{label}</dt><dd>{read(maker)}</dd></div>)}</dl>
                <button className="outline" type="button" onClick={() => setSelected((current) => current.filter((id) => id !== maker.id))}>Remove {maker.name} from comparison</button>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
