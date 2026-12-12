import { themeStorageKey } from "./brand-geometry";
import type { BuyerIntent } from "./buyer-intent";
import type { QuoteContext } from "./quote-evaluation";
import { compareMatches, evaluate, type Criteria, type MatchAlert, type SavedSearch } from "./saved-search";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { normalizeRecent } from "./recent-history";
import type { SourcingRequest } from "./sourcing/catalog";
import { emptyShortlist, type MakerShortlist } from "./saved-makers";
import { upsertProject, type SourcingProject } from "./sourcing-projects";
import type { BriefRevision } from "./project-brief";
import { findListings } from "./catalog";
import { availableCartUnits, demoCartLines, demoCartSubtotal, retailVariants, type DemoCartAddition } from "./product-commerce";

export type RequirementDetails = QuoteContext & { budget?: number; budgetCurrency?: string; specifications?: string; buyerIntent?: BuyerIntent };
export type QuoteDecision = {
  quoteId: string; supplierId: string; supplierName?: string; revision: number; quantity?: number;
  destination?: string; date: string; warnings: string[]; status: "selected";
};
export type QuoteWorkspace = {
  selected: string[]; shortlist: string[]; drafts: Record<string, string>;
  decisions: QuoteDecision[]; context?: QuoteContext;
};

export type Activity = {
  id: string;
  title: string;
  detail: string;
  date: string;
  status?: string;
  sourcing?: SourcingRequest;
  quoteContext?: RequirementDetails;
};
type Collection =
  | "orders"
  | "bookings"
  | "requirements"
  | "stock"
  | "messages"
  | "inventory"
  | "addresses"
  | "createdGroups";
type DemoState = Record<Collection, Activity[]> & {
  sourcingProjects: SourcingProject[];
  demoBriefRevisions: Record<string, BriefRevision[]>;
  saveDemoBriefRevisions: (id: string, revisions: BriefRevision[]) => void;
  saveSourcingProject: (project: SourcingProject) => void;
  makerShortlist: MakerShortlist;
  updateMakerShortlist: (update: (value: MakerShortlist) => MakerShortlist) => void;
  quoteWorkspaces: Record<string, QuoteWorkspace>;
  updateQuoteWorkspace: (id: string, update: (current: QuoteWorkspace) => QuoteWorkspace) => void;
  addBasketDemo: () => void;
  includeAlertSample: boolean;
  publishAlertSamples: () => void;
  savedSearches: SavedSearch[];
  matchAlerts: MatchAlert[];
  saveSearch: (criteria: Criteria, name: string, enabled: boolean, id?: string) => void;
  deleteSearch: (id: string) => void;
  checkMatches: () => void;
  readMatches: (key?: string) => void;
  cart: Record<string, number>;
  liked: string[];
  recent: string[];
  recentByAccount: Record<string, string[]>;
  groups: Record<string, number>;
  groupDeadline: number;
  theme: "light" | "dark";
  city: string;
  profile: string;
  business: string;
  setCart: (id: string, quantity: number) => void;
  addCartVariant: (product: string, variant: string, quantity: number) => DemoCartAddition;
  clearCart: () => void;
  checkout: (detail: string) => void;
  toggleLike: (id: string) => void;
  visit: (id: string, account?: string) => void;
  clearRecent: (account?: string) => void;
  join: (id: string, quantity: number) => void;
  setPreference: (
    patch: Partial<Pick<DemoState, "theme" | "city" | "profile" | "business">>,
  ) => void;
  add: (
    collection: Collection,
    title: string,
    detail: string,
    status?: string,
    sourcing?: SourcingRequest,
    quoteContext?: RequirementDetails,
  ) => void;
  update: (collection: Collection, id: string, status: string) => void;
};

function applyTheme(theme: DemoState["theme"]) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0A0A0A" : "#FFF6EC");
}

export const useDemo = create<DemoState>()(
  persist(
    (set, get) => ({
      sourcingProjects: [],
      demoBriefRevisions: {},
      saveDemoBriefRevisions: (id, revisions) => set((state) => ({ demoBriefRevisions: { ...state.demoBriefRevisions, [id]: revisions } })),
      saveSourcingProject: (project) => set((state) => ({ sourcingProjects: upsertProject(state.sourcingProjects, project) })),
      makerShortlist: emptyShortlist,
      updateMakerShortlist: (update) => set((state) => ({ makerShortlist: update(state.makerShortlist) })),
      quoteWorkspaces: {},
      updateQuoteWorkspace: (id, update) => set((state) => {
        if (!state.requirements.some((request) => request.id === id)) return state;
        return { quoteWorkspaces: { ...state.quoteWorkspaces,
          [id]: update(state.quoteWorkspaces[id] ?? { selected: [], shortlist: [], drafts: {}, decisions: [] }),
        } };
      }),
      addBasketDemo: () => set((state) => {
        const id = "demo-basket-comparison";
        if (state.requirements.some((request) => request.id === id)) return state;
        const deadline = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
        return { requirements: [{ id, title: "50 handmade baskets", detail: "Demo wholesale requirement for Chennai",
          date: new Date().toISOString(), status: "Demo", quoteContext: { quantity: 50, destination: "Chennai",
          deadline, custom: true, budget: 12000, budgetCurrency: "INR" } }, ...state.requirements] };
      }),
      includeAlertSample: false,
      publishAlertSamples: () => set({ includeAlertSample: true }),
      savedSearches: [],
      matchAlerts: [],
      saveSearch: (criteria, title, enabled, id) => set((state) => {
        const name = title.trim();
        if (!name || name.length > 80) throw new Error("Enter a name of 1 to 80 characters.");
        if (state.savedSearches.some((entry) => entry.id !== id && entry.query === criteria.query && entry.scope === criteria.scope))
          throw new Error("You already saved this search.");
        const previous = state.savedSearches.find((entry) => entry.id === id);
        const changed = previous?.query !== criteria.query || previous.scope !== criteria.scope;
        const baseline = changed || (enabled && !previous?.enabled);
        const search = {
          ...criteria, name, enabled, id: previous?.id ?? crypto.randomUUID(),
          checked: baseline ? new Date().toISOString() : previous.checked,
          seen: baseline ? [...new Set([
            ...(changed ? [] : previous.seen),
            ...evaluate(criteria, state.groupDeadline > Date.now(), state.includeAlertSample).map(({ id }) => id),
          ])] : previous.seen,
          revision: (previous?.revision ?? 0) + Number(changed),
        };
        return { savedSearches: previous ? state.savedSearches.map((entry) => entry.id === id ? search : entry) : [search, ...state.savedSearches] };
      }),
      deleteSearch: (id) => set((state) => ({
        savedSearches: state.savedSearches.filter((entry) => entry.id !== id),
        matchAlerts: state.matchAlerts.filter((alert) => alert.searchId !== id),
      })),
      checkMatches: () => set((state) => {
        if (!state.savedSearches.some((search) => search.enabled)) return state;
        const date = new Date().toISOString();
        const alerts: MatchAlert[] = [];
        const savedSearches = state.savedSearches.map((search) => {
          if (!search.enabled) return search;
          const result = compareMatches(search, evaluate(search, state.groupDeadline > Date.now(), state.includeAlertSample), date);
          alerts.push(...result.alerts);
          return result.search;
        });
        const existing = new Set(state.matchAlerts.map(({ key }) => key));
        return { savedSearches, matchAlerts: [...alerts.filter(({ key }) => !existing.has(key)), ...state.matchAlerts] };
      }),
      readMatches: (key) => set((state) => ({
        matchAlerts: state.matchAlerts.map((alert) => !key || key === alert.key ? { ...alert, read: true } : alert),
      })),
      cart: {},
      liked: [],
      recent: [],
      recentByAccount: {},
      groups: {},
      groupDeadline: Date.now() + 7 * 86400000,
      theme: typeof document !== "undefined" && document.documentElement.dataset.theme === "dark" ? "dark" : "light",
      city: "Chennai",
      profile: "",
      business: "",
      orders: [],
      bookings: [],
      requirements: [],
      stock: [],
      messages: [],
      inventory: [],
      addresses: [],
      createdGroups: [],
      setCart: (id, quantity) =>
        set((state) => ({
          cart: { ...state.cart, [id]: Math.max(0, Math.min(99, quantity)) },
        })),
      addCartVariant: (productId, variantId, quantity) => {
        const { cart, includeAlertSample } = get();
        const catalogue = findListings("", "shop", undefined, undefined, includeAlertSample);
        const product = catalogue.find(item => item.id === productId && !item.quoteOnly);
        const variant = product && retailVariants(product).find(item => item.id === variantId);
        if (!product || !variant || !variant.stock) return { ok: false, reason: "unavailable", remaining: 0 };
        const remaining = availableCartUnits(variant, cart);
        if (!Number.isSafeInteger(quantity) || quantity < 1) return { ok: false, reason: "invalid", remaining };
        if (quantity > remaining) return { ok: false, reason: "limit", remaining };
        const next = { ...cart, [variant.cartKey]: (cart[variant.cartKey] ?? 0) + quantity };
        const result: DemoCartAddition = {
          ok: true, key: variant.cartKey, product: product.name, variant: variant.label, sku: variant.sku,
          photo: variant.photos[0], quantity, unitPrice: variant.price, lineSubtotal: variant.price * quantity,
          cartSubtotal: demoCartSubtotal(demoCartLines(next, catalogue)),
        };
        set({ cart: next });
        return result;
      },
      clearCart: () => set({ cart: {} }),
      checkout: (detail) =>
        set((state) => {
          if (!Object.values(state.cart).some((quantity) => quantity > 0))
            return state;
          return {
            cart: {},
            orders: [
              {
                id: crypto.randomUUID(),
                title: "Demo retail order",
                detail,
                date: new Date().toISOString(),
                status: "Confirmed",
              },
              ...state.orders,
            ],
          };
        }),
      toggleLike: (id) =>
        set((state) => ({
          liked: state.liked.includes(id)
            ? state.liked.filter((item) => item !== id)
            : [...state.liked, id],
        })),
      visit: (id, account) => set((state) => {
        const current = account ? state.recentByAccount[account] : state.recent;
        if (current?.[0] === id) return state;
        const recent = normalizeRecent([id, ...(current ?? [])]);
        return account ? { recentByAccount: { ...state.recentByAccount, [account]: recent } } : { recent };
      }),
      clearRecent: (account) => set((state) => account
        ? { recentByAccount: { ...state.recentByAccount, [account]: [] } }
        : { recent: [] }),
      join: (id, quantity) =>
        set((state) => ({ groups: { ...state.groups, [id]: quantity } })),
      setPreference: (patch) => {
        if (patch.theme) applyTheme(patch.theme);
        set(patch);
      },
      add: (collection, title, detail, status, sourcing, quoteContext) =>
        set((state) => ({
          [collection]: [
            {
              id: crypto.randomUUID(),
              title,
              detail,
              date: new Date().toISOString(),
              status,
              sourcing,
              quoteContext,
            },
            ...state[collection],
          ],
        })),
      update: (collection, id, status) =>
        set((state) => ({
          [collection]: state[collection].map((item) =>
            item.id === id ? { ...item, status } : item,
          ),
        })),
    }),
    {
      name: themeStorageKey,
      storage: createJSONStorage(() => ({
        getItem: (key) => {
          try { return localStorage.getItem(key); } catch { return null; }
        },
        setItem: (key, value) => {
          try { localStorage.setItem(key, value); } catch { /* In-memory state still works. */ }
        },
        removeItem: (key) => {
          try { localStorage.removeItem(key); } catch { /* In-memory state still works. */ }
        },
      })),
      merge: (persisted, current) => {
        const saved = persisted as Partial<DemoState> | undefined;
        const theme = saved?.theme === "dark" ? "dark" : "light";
        applyTheme(theme);
        const profiles = saved?.recentByAccount;
        const recentByAccount = profiles && typeof profiles === "object" && !Array.isArray(profiles)
          ? Object.fromEntries(Object.entries(profiles).map(([id, recent]) => [id, normalizeRecent(recent)]))
          : {};
        return { ...current, ...saved, theme, recent: normalizeRecent(saved?.recent), recentByAccount };
      },
    },
  ),
);
