import { Link } from "react-router-dom";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { asset, products } from "./catalog";
import { retailVariants } from "./product-commerce";
import { demoRestockTransition, restockHref, type DemoRestockAction, type DemoRestockStatus } from "./restock-model";

type DemoRestock = {
  status: DemoRestockStatus;
  change: (action: DemoRestockAction) => void;
};

const useDemoRestock = create<DemoRestock>()(persist((set)=>({
  status: "idle",
  change: (action)=>set(({status})=>({status:demoRestockTransition(status,action)})),
}), {name:"locaiz-demo-restock", partialize:({status})=>({status})}));

const lamp = products.find(item=>item.id==="globe-lamp");
const gift = lamp && retailVariants(lamp).find(variant=>variant.id==="gift");

export function DemoRestockControls() {
  const {status,change}=useDemoRestock();
  return <section className="record market-stack" aria-label="Demo restock simulation">
    <p>Demo Mode · Gift packaging restock simulation. The sample cart uses catalogue stock.</p>
    {status==="idle" && <button className="outline" onClick={()=>change("subscribe")}>Notify me when back · Demo</button>}
    {status==="active" && <>
      <p role="status">Demo alert saved for Gift packaging</p>
      <div className="actions">
        <button className="outline" onClick={()=>change("simulate")}>Simulate Gift restock (0 to 5)</button>
        <button className="outline" onClick={()=>change("cancel")}>Cancel demo alert</button>
      </div>
    </>}
    {status==="notified" && <>
      <p role="status">Gift packaging restock simulated.</p>
      <div className="actions">
        <Link to="/account/notifications">View demo notification</Link>
        <button className="outline" onClick={()=>change("reset")}>Reset simulation</button>
      </div>
    </>}
  </section>;
}

export function DemoRestockAlerts() {
  const {status,change}=useDemoRestock();
  return <section className="record market-stack" aria-label="Demo Restock Alerts">
    <h2>Restock Alerts · Demo Mode</h2>
    {status==="idle" ? <p>No demo restock alerts.</p> : <>
      {gift?.photos[0] && <img src={asset(`images/${gift.photos[0]}.webp`)} alt="" width={96} height={72} />}
      <h3>{lamp?.name ?? "Walnut Globe Table Lamp"}</h3>
      <p>{status==="active" ? "Demo alert saved for Gift packaging." : "Gift packaging was restocked in the simulation."}</p>
      <div className="actions">
        <Link to={restockHref("globe-lamp","gift")}>View product</Link>
        {status==="active" && <button className="outline" onClick={()=>change("cancel")}>Cancel demo alert</button>}
      </div>
    </>}
  </section>;
}
