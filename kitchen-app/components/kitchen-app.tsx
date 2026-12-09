"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  Check,
  ChefHat,
  Clock3,
  CookingPot,
  House,
  Leaf,
  LoaderCircle,
  LogOut,
  Plus,
  Search,
  ShoppingBasket,
  Snowflake,
  Sun,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = {
  INICIO: "inicio",
  INVENTARIO: "inventario",
  SEMANA: "semana",
  COMPRAS: "compras",
  RECETAS: "recetas",
} as const;

type Tab = (typeof TABS)[keyof typeof TABS];
type Entity = Record<string, unknown>;

interface KitchenData {
  products: Entity[];
  stock: Entity[];
  shoppingList: Entity[];
  mealPlan: Entity[];
  mealSections: Entity[];
  locations: Entity[];
  quantityUnits: Entity[];
  productGroups: Entity[];
  recipes: Entity[];
  fulfillment: Entity[];
}

const EMPTY_DATA: KitchenData = {
  products: [],
  stock: [],
  shoppingList: [],
  mealPlan: [],
  mealSections: [],
  locations: [],
  quantityUnits: [],
  productGroups: [],
  recipes: [],
  fulfillment: [],
};

const NAV_ITEMS = [
  { id: TABS.INICIO, label: "Inicio", icon: House },
  { id: TABS.INVENTARIO, label: "Inventario", icon: CookingPot },
  { id: TABS.SEMANA, label: "Semana", icon: Sun },
  { id: TABS.COMPRAS, label: "Compras", icon: ShoppingBasket },
  { id: TABS.RECETAS, label: "Recetas", icon: ChefHat },
] as const;

const LOCATION_ICONS = [Leaf, Snowflake, CookingPot];

function asEntity(value: unknown): Entity {
  return typeof value === "object" && value !== null
    ? (value as Entity)
    : {};
}

function asList(value: unknown): Entity[] {
  return Array.isArray(value) ? value.map(asEntity) : [];
}

function stringValue(value: unknown, fallback = "") {
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : fallback;
}

function displayUnitName(value: unknown) {
  const name = stringValue(value);
  const translations: Record<string, string> = {
    piece: "Unidad",
    pieces: "Unidades",
    pack: "Paquete",
    packs: "Paquetes",
    gram: "Gramo",
    grams: "Gramos",
    kilogram: "Kilogramo",
    kilograms: "Kilogramos",
    milliliter: "Mililitro",
    milliliters: "Mililitros",
    liter: "Litro",
    liters: "Litros",
    bottle: "Botella",
    can: "Lata",
  };
  return translations[name.toLocaleLowerCase("en")] ?? name;
}

function displayLocationName(value: unknown) {
  const name = stringValue(value);
  const translations: Record<string, string> = {
    fridge: "Heladera",
    refrigerator: "Heladera",
    freezer: "Freezer",
    pantry: "Alacena",
    cellar: "Despensa",
    shelf: "Estante",
  };
  return translations[name.toLocaleLowerCase("en")] ?? name;
}

function numberValue(value: unknown) {
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

function dateInArgentina(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatCurrency(amount: number) {
  return amount.toLocaleString("es-AR", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: 2,
  });
}

async function apiRequest<T = unknown>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/grocy/${path}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const payload = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = asEntity(payload);
    throw new Error(stringValue(error.error, "No se pudo completar la operación."));
  }
  return payload as T;
}

async function loadKitchenData(): Promise<KitchenData> {
  const [
    products,
    stock,
    shoppingList,
    mealPlan,
    mealSections,
    locations,
    quantityUnits,
    productGroups,
    recipes,
    fulfillment,
  ] = await Promise.all([
    apiRequest("objects/products"),
    apiRequest("stock"),
    apiRequest("objects/shopping_list"),
    apiRequest("objects/meal_plan"),
    apiRequest("objects/meal_plan_sections"),
    apiRequest("objects/locations"),
    apiRequest("objects/quantity_units"),
    apiRequest("objects/product_groups"),
    apiRequest("objects/recipes"),
    apiRequest("recipes/fulfillment"),
  ]);

  return {
    products: asList(products),
    stock: asList(stock),
    shoppingList: asList(shoppingList),
    mealPlan: asList(mealPlan),
    mealSections: asList(mealSections),
    locations: asList(locations),
    quantityUnits: asList(quantityUnits),
    productGroups: asList(productGroups),
    recipes: asList(recipes),
    fulfillment: asList(fulfillment),
  };
}

function getProductName(item: Entity, products: Entity[]) {
  const nested = asEntity(item.product);
  const productId = numberValue(item.product_id ?? nested.id);
  const product = products.find((entry) => numberValue(entry.id) === productId);
  return stringValue(item.product_name ?? nested.name ?? product?.name, "Producto");
}

function getUnitName(product: Entity, units: Entity[]) {
  const unitId = numberValue(product.qu_id_stock);
    return displayUnitName(
      units.find((unit) => numberValue(unit.id) === unitId)?.name,
    ) || "unidades";
}

function getStockForProduct(productId: number, stock: Entity[]) {
  return stock.find((entry) => {
    const nested = asEntity(entry.product);
    return numberValue(entry.product_id ?? nested.id) === productId;
  });
}

function getRecipeName(recipeId: number, recipes: Entity[]) {
  return stringValue(
    recipes.find((recipe) => numberValue(recipe.id) === recipeId)?.name,
    "Receta",
  );
}

function getFulfillment(recipeId: number, fulfillment: Entity[]) {
  return fulfillment.find((entry) => numberValue(entry.recipe_id) === recipeId);
}

function Header({
  onLogout,
  pending,
}: {
  onLogout: () => void;
  pending: boolean;
}) {
  const today = new Intl.DateTimeFormat("es-AR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Argentina/Buenos_Aires",
  }).format(new Date());

  return (
    <header className="flex items-center justify-between">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
          {today}
        </p>
        <h1 className="mt-1 text-[1.8rem] font-semibold leading-tight tracking-[-0.055em]">
          Buen día, Agus
        </h1>
      </div>
      <button
        aria-label="Cerrar sesión"
        className="flex size-10 items-center justify-center rounded-full border border-line bg-white text-muted transition hover:text-foreground disabled:opacity-50"
        disabled={pending}
        onClick={onLogout}
        type="button"
      >
        <LogOut size={17} />
      </button>
    </header>
  );
}

function ShoppingCard({
  data,
  busy,
  onToggle,
  onNavigate,
}: {
  data: KitchenData;
  busy: boolean;
  onToggle: (item: Entity) => void;
  onNavigate: () => void;
}) {
  const pending = data.shoppingList.filter((item) => numberValue(item.done) !== 1);

  return (
    <section className="rounded-2xl bg-surface p-5 shadow-[0_12px_36px_-30px_rgba(32,38,31,0.38)] sm:p-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2 text-accent">
            <ShoppingBasket size={17} strokeWidth={2} />
            <p className="text-xs font-semibold uppercase tracking-[0.14em]">
              Para comprar
            </p>
          </div>
          <h2 className="mt-2 text-2xl font-semibold tracking-[-0.05em]">
            {pending.length} {pending.length === 1 ? "pendiente" : "pendientes"}
          </h2>
        </div>
        <button
          aria-label="Abrir compras"
          className="flex size-9 items-center justify-center rounded-full bg-accent-soft text-accent"
          onClick={onNavigate}
          type="button"
        >
          <ArrowRight size={17} />
        </button>
      </div>
      {data.shoppingList.length === 0 ? (
        <p className="mt-4 text-sm text-muted">La lista está vacía.</p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {data.shoppingList.slice(0, 4).map((item) => {
            const checked = numberValue(item.done) === 1;
            return (
              <li className="py-3 first:pt-1 last:pb-0" key={stringValue(item.id)}>
                <button
                  aria-pressed={checked}
                  className="flex w-full items-center gap-3 text-left"
                  disabled={busy}
                  onClick={() => onToggle(item)}
                  type="button"
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border transition",
                      checked
                        ? "border-accent bg-accent text-white"
                        : "border-stone-300 bg-white",
                    )}
                  >
                    {checked && <Check size={13} strokeWidth={2.6} />}
                  </span>
                  <span
                    className={cn(
                      "flex flex-1 items-center justify-between gap-3",
                      checked && "text-muted line-through",
                    )}
                  >
                    <span className="font-medium">
                      {getProductName(item, data.products)}
                    </span>
                    <span className="text-sm text-muted">
                      {stringValue(item.amount)}{" "}
                      {stringValue(
                        data.quantityUnits.find(
                          (unit) => numberValue(unit.id) === numberValue(item.qu_id),
                        )?.name,
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button
        className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-accent"
        onClick={onNavigate}
        type="button"
      >
        <Plus size={16} />
        Abrir lista de compras
      </button>
    </section>
  );
}

function TodayCard({
  data,
  onNavigate,
}: {
  data: KitchenData;
  onNavigate: () => void;
}) {
  const today = dateInArgentina();
  const entries = data.mealPlan.filter((entry) => stringValue(entry.day) === today);
  const meals = entries.filter((entry) => stringValue(entry.type) === "recipe");

  return (
    <section className="rounded-2xl bg-green-50 p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-accent">
          <Sun size={17} strokeWidth={2} />
          <p className="text-xs font-semibold uppercase tracking-[0.14em]">
            Hoy en la mesa
          </p>
        </div>
        <span className="rounded-full bg-white/75 px-3 py-1 text-xs font-semibold text-accent">
          {new Intl.DateTimeFormat("es-AR", {
            weekday: "long",
            timeZone: "America/Argentina/Buenos_Aires",
          }).format(new Date())}
        </span>
      </div>
      {meals.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Todavía no hay comidas planificadas.</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {meals.slice(0, 4).map((meal) => {
            const section = data.mealSections.find(
              (entry) => numberValue(entry.id) === numberValue(meal.section_id),
            );
            return (
              <article
                className="rounded-2xl border border-white/80 bg-white/75 p-4"
                key={stringValue(meal.id)}
              >
                <p className="text-[10px] font-bold tracking-[0.15em] text-muted">
                  {stringValue(section?.name, "MENÚ")}
                </p>
                <h3 className="mt-2 font-semibold tracking-[-0.025em]">
                  {getRecipeName(numberValue(meal.recipe_id), data.recipes)}
                </h3>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted">
                  <Clock3 size={13} />
                  {stringValue(meal.recipe_servings, "1")} porciones
                </p>
              </article>
            );
          })}
        </div>
      )}
      <button
        className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-accent"
        onClick={onNavigate}
        type="button"
      >
        Ver la semana
        <ArrowRight size={16} />
      </button>
    </section>
  );
}

function InventoryPreview({
  data,
  onNavigate,
}: {
  data: KitchenData;
  onNavigate: () => void;
}) {
  const productsWithStock = data.products.filter((product) => {
    const stock = getStockForProduct(numberValue(product.id), data.stock);
    return numberValue(stock?.amount_aggregated ?? stock?.amount) > 0;
  });
  const visible = productsWithStock.slice(0, 3);

  return (
    <section>
      <div className="mb-3 flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            A mano
          </p>
          <h2 className="mt-1 text-xl font-semibold tracking-[-0.04em]">
            En tu cocina
          </h2>
        </div>
        <button
          aria-label="Abrir inventario"
          className="flex size-9 items-center justify-center rounded-full border border-line bg-white text-muted"
          onClick={onNavigate}
          type="button"
        >
          <Search size={17} />
        </button>
      </div>
      {visible.length === 0 ? (
        <p className="rounded-2xl border border-line bg-white p-4 text-sm text-muted">
          Todavía no hay productos con stock.
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          {visible.map((product, index) => {
            const Icon = LOCATION_ICONS[index % LOCATION_ICONS.length];
            const stock = getStockForProduct(numberValue(product.id), data.stock);
            const location = data.locations.find(
              (entry) => numberValue(entry.id) === numberValue(product.location_id),
            );
            return (
              <article
                className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3.5"
                key={stringValue(product.id)}
              >
                <span className="flex size-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Icon size={18} strokeWidth={1.8} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">
                    {stringValue(product.name)}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted">
                    {stringValue(stock?.amount_aggregated ?? stock?.amount)}{" "}
                    {getUnitName(product, data.quantityUnits)}
                    {location ? ` · ${displayLocationName(location.name)}` : ""}
                  </span>
                </span>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function KitchenSummary({ data }: { data: KitchenData }) {
  const inStock = data.stock.filter(
    (item) => numberValue(item.amount_aggregated ?? item.amount) > 0,
  ).length;

  return (
    <section className="flex items-center justify-between rounded-2xl border border-line bg-white/70 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-warm text-amber-800">
          <ArrowDownRight size={17} />
        </span>
        <div>
          <p className="text-sm font-semibold">Tu cocina, al día</p>
          <p className="text-xs text-muted">
            {data.products.length} productos · {data.locations.length} ubicaciones
          </p>
        </div>
      </div>
      <span className="text-sm font-semibold text-accent">{inStock}</span>
    </section>
  );
}

function InventoryView({
  data,
  onStockAction,
  onCreateProduct,
  busy,
}: {
  data: KitchenData;
  onStockAction: (product: Entity, action: "add" | "consume") => void;
  onCreateProduct: () => void;
  busy: boolean;
}) {
  const [search, setSearch] = useState("");
  const filtered = data.products.filter((product) =>
    stringValue(product.name).toLocaleLowerCase("es-AR").includes(search.toLocaleLowerCase("es-AR")),
  );

  return (
    <section>
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            Mi cocina
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.06em]">Inventario</h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted">{filtered.length} productos</span>
          <button
            className="flex h-9 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white"
            onClick={onCreateProduct}
            type="button"
          >
            <Plus size={15} />
            Nuevo
          </button>
        </div>
      </div>
      <label className="mt-5 flex h-12 items-center gap-2.5 rounded-xl border border-line bg-white px-3.5">
        <Search className="text-muted" size={18} />
        <input
          className="w-full bg-transparent text-sm outline-none placeholder:text-stone-400"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Buscar alimento"
          value={search}
        />
      </label>
      <div className="mt-4 space-y-2">
        {filtered.map((product) => {
          const stock = getStockForProduct(numberValue(product.id), data.stock);
          const amount = numberValue(stock?.amount_aggregated ?? stock?.amount);
          const location = data.locations.find(
            (entry) => numberValue(entry.id) === numberValue(product.location_id),
          );
          return (
            <article
              className="rounded-2xl border border-line bg-white p-4"
              key={stringValue(product.id)}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{stringValue(product.name)}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {amount.toLocaleString("es-AR")} {getUnitName(product, data.quantityUnits)}
                    {location ? ` · ${displayLocationName(location.name)}` : " · Sin ubicación"}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold",
                    amount > 0 ? "bg-accent-soft text-accent" : "bg-stone-100 text-stone-500",
                  )}
                >
                  {amount > 0 ? "En stock" : "Sin stock"}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  className="flex-1 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  disabled={busy}
                  onClick={() => onStockAction(product, "add")}
                  type="button"
                >
                  Registrar compra
                </button>
                <button
                  className="flex-1 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold disabled:opacity-50"
                  disabled={busy || amount <= 0}
                  onClick={() => onStockAction(product, "consume")}
                  type="button"
                >
                  Descontar
                </button>
              </div>
            </article>
          );
        })}
        {filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-stone-300 px-5 py-9 text-center">
            <p className="font-semibold">Todavía no hay productos</p>
            <p className="mt-1 text-sm text-muted">
              Cargá el primero y después vas a poder elegirlo en compras.
            </p>
            <button
              className="mt-4 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white"
              onClick={onCreateProduct}
              type="button"
            >
              Crear producto
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

function ShoppingView({
  data,
  busy,
  onToggle,
  onAdd,
  onRemove,
  onBuy,
  onCreateProduct,
}: {
  data: KitchenData;
  busy: boolean;
  onToggle: (item: Entity) => void;
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onRemove: (item: Entity) => void;
  onBuy: (item: Entity) => void;
  onCreateProduct: () => void;
}) {
  return (
    <section>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
        Supermercado
      </p>
      <h1 className="mt-1 text-3xl font-semibold tracking-[-0.06em]">Compras</h1>
      {data.products.length === 0 && (
        <div className="mt-5 rounded-2xl border border-dashed border-stone-300 px-5 py-7 text-center">
          <p className="font-semibold">Primero cargá tus productos</p>
          <p className="mt-1 text-sm text-muted">
            La instalación de Grocy arranca vacía. Creá uno acá y ya va a aparecer para elegir.
          </p>
          <button
            className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white"
            onClick={onCreateProduct}
            type="button"
          >
            <Plus size={17} />
            Crear producto
          </button>
        </div>
      )}
      <form className="mt-5 grid grid-cols-[1fr_5.5rem_auto] gap-2" onSubmit={onAdd}>
        <select
          className="h-12 min-w-0 rounded-xl border border-line bg-white px-3 text-sm"
          name="product_id"
          required
        >
          <option value="">Elegí un producto</option>
          {data.products.map((product) => (
            <option key={stringValue(product.id)} value={stringValue(product.id)}>
              {stringValue(product.name)}
            </option>
          ))}
        </select>
        <input
          className="h-12 w-full rounded-xl border border-line bg-white px-2 text-sm"
          min="0.01"
          name="amount"
          placeholder="Cant."
          required
          step="any"
          type="number"
        />
        <button
          aria-label="Agregar a compras"
          className="flex size-12 items-center justify-center rounded-xl bg-accent text-white disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          <Plus size={20} />
        </button>
      </form>
      <p className="mt-2 text-xs text-muted">
        Al comprar, registrá la compra desde Inventario para actualizar stock y precio.
      </p>
      {data.shoppingList.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-stone-300 px-5 py-10 text-center">
          <ShoppingBasket className="mx-auto text-accent" size={25} />
          <p className="mt-3 font-semibold">Lista vacía</p>
          <p className="mt-1 text-sm text-muted">Agregá lo que te falta para cocinar.</p>
        </div>
      ) : (
        <ul className="mt-5 divide-y divide-line rounded-2xl border border-line bg-white px-4">
          {data.shoppingList.map((item) => {
            const checked = numberValue(item.done) === 1;
            const unit = data.quantityUnits.find(
              (entry) => numberValue(entry.id) === numberValue(item.qu_id),
            );
            return (
              <li className="flex items-center gap-3 py-3.5" key={stringValue(item.id)}>
                <button
                  aria-pressed={checked}
                  className={cn(
                    "flex size-5 shrink-0 items-center justify-center rounded-md border",
                    checked ? "border-accent bg-accent text-white" : "border-stone-300",
                  )}
                  disabled={busy}
                  onClick={() => onToggle(item)}
                  type="button"
                >
                  {checked && <Check size={13} />}
                </button>
                <span className={cn("min-w-0 flex-1", checked && "text-muted line-through")}>
                  <span className="block truncate text-sm font-semibold">
                    {getProductName(item, data.products)}
                  </span>
                  <span className="text-xs text-muted">
                    {stringValue(item.amount)} {stringValue(unit?.name)}
                  </span>
                </span>
                <button
                  aria-label={`Registrar compra de ${getProductName(item, data.products)}`}
                  className="flex size-9 items-center justify-center rounded-full text-accent hover:bg-accent-soft"
                  disabled={busy || checked}
                  onClick={() => onBuy(item)}
                  type="button"
                >
                  <Check size={16} />
                </button>
                <button
                  aria-label={`Quitar ${getProductName(item, data.products)}`}
                  className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-red-50 hover:text-red-700"
                  disabled={busy}
                  onClick={() => onRemove(item)}
                  type="button"
                >
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function WeekView({
  data,
  busy,
  onAdd,
  onRemove,
}: {
  data: KitchenData;
  busy: boolean;
  onAdd: (event: FormEvent<HTMLFormElement>) => void;
  onRemove: (item: Entity) => void;
}) {
  const [weekOffset, setWeekOffset] = useState(0);
  const base = new Date(`${dateInArgentina()}T12:00:00-03:00`);
  const day = base.getDay() || 7;
  base.setDate(base.getDate() - day + 1 + weekOffset * 7);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(base);
    date.setDate(base.getDate() + index);
    return dateInArgentina(date);
  });

  return (
    <section>
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
            Planificá sin vueltas
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-[-0.06em]">La semana</h1>
        </div>
        <div className="flex gap-1">
          <button
            aria-label="Semana anterior"
            className="size-9 rounded-full border border-line bg-white"
            onClick={() => setWeekOffset((current) => current - 1)}
            type="button"
          >
            ‹
          </button>
          <button
            aria-label="Semana siguiente"
            className="size-9 rounded-full border border-line bg-white"
            onClick={() => setWeekOffset((current) => current + 1)}
            type="button"
          >
            ›
          </button>
        </div>
      </div>
      <form className="mt-5 grid gap-2 rounded-2xl border border-line bg-white p-4" onSubmit={onAdd}>
        <p className="text-sm font-semibold">Sumar una comida</p>
        <div className="grid grid-cols-2 gap-2">
          <select className="h-11 rounded-xl border border-line bg-white px-3 text-sm" name="day" required>
            {days.map((date) => (
              <option key={date} value={date}>
                {new Intl.DateTimeFormat("es-AR", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  timeZone: "America/Argentina/Buenos_Aires",
                }).format(new Date(`${date}T12:00:00-03:00`))}
              </option>
            ))}
          </select>
          <select className="h-11 rounded-xl border border-line bg-white px-3 text-sm" name="section_id" required>
            {data.mealSections.map((section) => (
              <option key={stringValue(section.id)} value={stringValue(section.id)}>
                {stringValue(section.name)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-[1fr_5rem_auto] gap-2">
          <select className="h-11 min-w-0 rounded-xl border border-line bg-white px-3 text-sm" name="recipe_id" required>
            <option value="">Elegí una receta</option>
            {data.recipes
              .filter((recipe) => !recipe.type || recipe.type === "normal")
              .map((recipe) => (
                <option key={stringValue(recipe.id)} value={stringValue(recipe.id)}>
                  {stringValue(recipe.name)}
                </option>
              ))}
          </select>
          <input
            className="h-11 w-full rounded-xl border border-line px-2 text-sm"
            defaultValue="2"
            min="0.01"
            name="recipe_servings"
            required
            step="any"
            type="number"
          />
          <button
            aria-label="Agregar comida"
            className="flex size-11 items-center justify-center rounded-xl bg-accent text-white disabled:opacity-50"
            disabled={busy || data.mealSections.length === 0}
            type="submit"
          >
            <Plus size={19} />
          </button>
        </div>
      </form>
      <div className="mt-5 space-y-3">
        {days.map((date) => {
          const entries = data.mealPlan.filter(
            (entry) => stringValue(entry.day) === date && stringValue(entry.type) === "recipe",
          );
          return (
            <article className="rounded-2xl border border-line bg-white p-4" key={date}>
              <h2 className="font-semibold capitalize">
                {new Intl.DateTimeFormat("es-AR", {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                  timeZone: "America/Argentina/Buenos_Aires",
                }).format(new Date(`${date}T12:00:00-03:00`))}
              </h2>
              {entries.length === 0 ? (
                <p className="mt-2 text-sm text-muted">Sin comidas planificadas.</p>
              ) : (
                <ul className="mt-2 divide-y divide-line">
                  {entries.map((entry) => (
                    <li className="flex items-center justify-between gap-3 py-2.5" key={stringValue(entry.id)}>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">
                          {getRecipeName(numberValue(entry.recipe_id), data.recipes)}
                        </span>
                        <span className="text-xs text-muted">
                          {stringValue(entry.recipe_servings, "1")} porciones
                        </span>
                      </span>
                      <button
                        aria-label="Quitar del menú"
                        className="flex size-8 items-center justify-center rounded-full text-muted hover:bg-red-50 hover:text-red-700"
                        disabled={busy}
                        onClick={() => onRemove(entry)}
                        type="button"
                      >
                        <Trash2 size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function RecipesView({
  data,
  busy,
  onCook,
  onAddMissing,
}: {
  data: KitchenData;
  busy: boolean;
  onCook: (recipeId: number) => void;
  onAddMissing: (recipeId: number) => void;
}) {
  const recipes = data.recipes.filter(
    (recipe) => !recipe.type || recipe.type === "normal",
  );
  const ready = recipes.filter(
    (recipe) => getFulfillment(numberValue(recipe.id), data.fulfillment)?.need_fulfilled === true
      || numberValue(getFulfillment(numberValue(recipe.id), data.fulfillment)?.need_fulfilled) === 1,
  ).length;

  return (
    <section>
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
        Con lo que ya tenés
      </p>
      <h1 className="mt-1 text-3xl font-semibold tracking-[-0.06em]">Recetas</h1>
      <p className="mt-2 text-sm text-muted">
        {ready} de {recipes.length} se pueden preparar ahora.
      </p>
      <div className="mt-5 space-y-3">
        {recipes.map((recipe) => {
          const fulfillment = getFulfillment(numberValue(recipe.id), data.fulfillment);
          const canCook =
            fulfillment?.need_fulfilled === true ||
            numberValue(fulfillment?.need_fulfilled) === 1;
          const missing = numberValue(fulfillment?.missing_products_count);
          return (
            <article className="rounded-2xl border border-line bg-white p-4" key={stringValue(recipe.id)}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-semibold">{stringValue(recipe.name)}</h2>
                  <p className="mt-1 text-sm text-muted">
                    {canCook
                      ? "Tenés todo para prepararla."
                      : `${missing} ${missing === 1 ? "ingrediente faltante" : "ingredientes faltantes"}`}
                  </p>
                  {typeof fulfillment?.costs === "number" && (
                    <p className="mt-1 text-xs text-muted">
                      Costo estimado: {formatCurrency(fulfillment.costs)}
                    </p>
                  )}
                </div>
                <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", canCook ? "bg-accent-soft text-accent" : "bg-warm text-amber-800")}>
                  {canCook ? "Disponible" : "Faltan cosas"}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                {canCook ? (
                  <button
                    className="flex-1 rounded-xl bg-accent px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    disabled={busy}
                    onClick={() => onCook(numberValue(recipe.id))}
                    type="button"
                  >
                    Ya la cociné
                  </button>
                ) : (
                  <button
                    className="flex-1 rounded-xl border border-line px-3 py-2.5 text-sm font-semibold disabled:opacity-50"
                    disabled={busy || missing === 0}
                    onClick={() => onAddMissing(numberValue(recipe.id))}
                    type="button"
                  >
                    Agregar faltantes a compras
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {recipes.length === 0 && (
          <p className="rounded-2xl border border-dashed border-stone-300 p-7 text-center text-sm text-muted">
            Todavía no cargaste recetas en Grocy.
          </p>
        )}
      </div>
    </section>
  );
}

function StockActionDialog({
  product,
  action,
  data,
  busy,
  onClose,
  onSubmit,
}: {
  product: Entity;
  action: "add" | "consume";
  shoppingItem?: Entity;
  data: KitchenData;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <div className="fixed inset-0 z-20 flex items-end justify-center bg-black/35 p-3 sm:items-center">
      <form
        className="w-full max-w-md rounded-3xl bg-surface p-5 shadow-xl sm:p-6"
        onSubmit={onSubmit}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              {action === "add" ? "Registrar compra" : "Descontar del stock"}
            </p>
            <h2 className="mt-1 text-xl font-semibold">{stringValue(product.name)}</h2>
          </div>
          <button
            aria-label="Cerrar"
            className="size-9 rounded-full border border-line text-muted"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>
        <label className="mt-5 block">
          <span className="mb-1.5 block text-sm font-medium">
            Cantidad (
            {action === "add"
              ? stringValue(
                  data.quantityUnits.find(
                    (unit) =>
                      numberValue(unit.id) === numberValue(product.qu_id_purchase),
                  )?.name,
                  getUnitName(product, data.quantityUnits),
                )
              : getUnitName(product, data.quantityUnits)}
            )
          </span>
          <input
            autoFocus
            className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
            min="0.01"
            name="amount"
            required
            step="any"
            type="number"
          />
        </label>
        {action === "add" ? (
          <>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-sm font-medium">Vencimiento</span>
              <input
                className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
                min={dateInArgentina()}
                name="best_before_date"
                type="date"
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-sm font-medium">Precio total de la compra en ARS</span>
              <input
                className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
                min="0"
                name="price"
                placeholder="Opcional"
                step="0.01"
                type="number"
              />
            </label>
            <label className="mt-3 block">
              <span className="mb-1.5 block text-sm font-medium">Ubicación</span>
              <select
                className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
                defaultValue={stringValue(product.location_id)}
                name="location_id"
              >
                <option value="">Usar ubicación habitual</option>
                {data.locations.map((location) => (
                  <option key={stringValue(location.id)} value={stringValue(location.id)}>
                    {stringValue(location.name)}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
        <button
          className="mt-5 h-12 w-full rounded-xl bg-accent text-sm font-semibold text-white disabled:opacity-50"
          disabled={busy}
          type="submit"
        >
          {action === "add" ? "Guardar compra" : "Descontar"}
        </button>
      </form>
    </div>
  );
}

function ProductCreateDialog({
  data,
  busy,
  onClose,
  onSubmit,
}: {
  data: KitchenData;
  busy: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [productName, setProductName] = useState("");
  const [productUrl, setProductUrl] = useState("");
  const [importedPrice, setImportedPrice] = useState<number | null>(null);
  const [productImage, setProductImage] = useState("");
  const [productDetails, setProductDetails] = useState<{
    brand: string;
    description: string;
    barcode: string;
    category: string;
  }>({ brand: "", description: "", barcode: "", category: "" });
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);

  async function importProduct() {
    setImportError("");
    setImportedPrice(null);
    setProductImage("");
    setProductDetails({ brand: "", description: "", barcode: "", category: "" });
    setImporting(true);
    try {
      const response = await fetch("/api/product-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: productUrl.trim() }),
      });
      const payload = asEntity(await response.json());
      if (!response.ok) {
        throw new Error(stringValue(payload.error, "No pude leer ese link."));
      }
      setProductName(stringValue(payload.name));
      setImportedPrice(
        typeof payload.price === "number" ? payload.price : null,
      );
      setProductImage(stringValue(payload.image));
      setProductDetails({
        brand: stringValue(payload.brand),
        description: stringValue(payload.description),
        barcode: stringValue(payload.barcode),
        category: stringValue(payload.category),
      });
    } catch (cause) {
      setImportError(
        cause instanceof Error ? cause.message : "No pude leer ese link.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <div
      aria-labelledby="create-product-title"
      aria-modal="true"
      className="fixed inset-0 z-20 flex items-end justify-center overflow-y-auto bg-black/35 p-3 sm:items-center"
      role="dialog"
    >
      <form
        className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-md overflow-y-auto rounded-3xl bg-surface p-5 shadow-xl sm:p-6"
        onSubmit={onSubmit}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              Catálogo de Grocy
            </p>
            <h2 className="mt-1 text-xl font-semibold" id="create-product-title">
              Nuevo producto
            </h2>
          </div>
          <button
            aria-label="Cerrar"
            className="size-9 rounded-full border border-line text-muted"
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>
        <label className="mt-5 block">
          <span className="mb-1.5 block text-sm font-medium">
            Link del producto (opcional)
          </span>
          <span className="flex gap-2">
            <input
              className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-white px-3.5 text-sm"
              inputMode="url"
              onChange={(event) => setProductUrl(event.target.value)}
              placeholder="Pegá un link de Mercado Libre o súper"
              type="url"
              value={productUrl}
            />
            <button
              className="shrink-0 rounded-xl border border-line px-3 text-sm font-semibold disabled:opacity-50"
              disabled={importing || !productUrl.trim()}
              onClick={() => void importProduct()}
              type="button"
            >
              {importing ? "Leyendo..." : "Extraer"}
            </button>
          </span>
          <span className="mt-1.5 block text-xs text-muted">
            Importa el nombre y, si la tienda lo publica, el precio para que lo revises.
          </span>
          {importError && (
            <span className="mt-2 block text-sm text-red-700" role="alert">
              {importError}
            </span>
          )}
          {importedPrice !== null && (
            <span className="mt-2 block text-sm font-medium text-accent">
              Precio encontrado: {formatCurrency(importedPrice)}. Revisalo antes de cargar.
            </span>
          )}
          {productImage && (
            <span
              aria-label="Imagen encontrada en la página"
              className="mt-3 block h-24 w-24 rounded-xl border border-line bg-white bg-contain bg-center bg-no-repeat"
              role="img"
              style={{ backgroundImage: `url("${productImage}")` }}
            />
          )}
          {(productDetails.brand ||
            productDetails.description ||
            productDetails.barcode ||
            productDetails.category) && (
            <span className="mt-3 block rounded-xl bg-accent-soft p-3 text-sm">
              {productDetails.category && (
                <span className="block">
                  <strong>Categoría:</strong> {productDetails.category}
                </span>
              )}
              {productDetails.brand && (
                <span className="block">
                  <strong>Marca:</strong> {productDetails.brand}
                </span>
              )}
              {productDetails.barcode && (
                <span className="mt-1 block">
                  <strong>Código:</strong> {productDetails.barcode}
                </span>
              )}
              {productDetails.description && (
                <span className="mt-1 block text-muted">
                  {productDetails.description}
                </span>
              )}
            </span>
          )}
        </label>
        <label className="mt-4 block">
          <span className="mb-1.5 block text-sm font-medium">Nombre</span>
          <input
            className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
            maxLength={100}
            name="name"
            onChange={(event) => setProductName(event.target.value)}
            placeholder="Ej. Leche"
            required
            value={productName}
          />
        </label>
        <input name="imported_brand" type="hidden" value={productDetails.brand} />
        <input
          name="imported_description"
          type="hidden"
          value={productDetails.description}
        />
        <input
          name="imported_barcode"
          type="hidden"
          value={productDetails.barcode}
        />
        <input
          name="imported_category"
          type="hidden"
          value={productDetails.category}
        />
        <label className="mt-3 block">
          <span className="mb-1.5 block text-sm font-medium">Unidad</span>
          <select
            className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
            name="quantity_unit_id"
            required
          >
            {data.quantityUnits.map((unit) => (
              <option key={stringValue(unit.id)} value={stringValue(unit.id)}>
                {displayUnitName(unit.name)}
              </option>
            ))}
          </select>
        </label>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-sm font-medium">Ubicación habitual</span>
          <select
            className="h-12 w-full rounded-xl border border-line bg-white px-3.5 text-sm"
            name="location_id"
            required
          >
            {data.locations.map((location) => (
              <option key={stringValue(location.id)} value={stringValue(location.id)}>
                {displayLocationName(location.name)}
              </option>
            ))}
          </select>
        </label>
        <button
          className="mt-5 h-12 w-full rounded-xl bg-accent text-sm font-semibold text-white disabled:opacity-50"
          disabled={busy || data.quantityUnits.length === 0 || data.locations.length === 0}
          type="submit"
        >
          {busy ? "Guardando..." : "Guardar producto"}
        </button>
      </form>
    </div>
  );
}

export function KitchenApp() {
  const [activeTab, setActiveTab] = useState<Tab>(TABS.INICIO);
  const [data, setData] = useState<KitchenData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<{
    product: Entity;
    action: "add" | "consume";
    shoppingItem?: Entity;
  } | null>(null);
  const [creatingProduct, setCreatingProduct] = useState(false);

  async function refresh() {
    setError("");
    try {
      setData(await loadKitchenData());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudieron cargar los datos.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    loadKitchenData()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(
            cause instanceof Error
              ? cause.message
              : "No se pudieron cargar los datos.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function perform(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await refresh();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo guardar el cambio.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }

  async function toggleShoppingItem(item: Entity) {
    await perform(() =>
      apiRequest(`objects/shopping_list/${encodeURIComponent(stringValue(item.id))}`, {
        method: "PUT",
        body: JSON.stringify({ done: numberValue(item.done) === 1 ? 0 : 1 }),
      }),
    );
  }

  async function addShoppingItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const productId = Number(values.get("product_id"));
    const product = data.products.find((item) => numberValue(item.id) === productId);
    if (!productId || !product) return;
    const success = await perform(async () => {
      const details = asEntity(await apiRequest(`stock/products/${productId}`));
      const conversion =
        numberValue(details.qu_conversion_factor_purchase_to_stock) || 1;
      await apiRequest("stock/shoppinglist/add-product", {
        method: "POST",
        body: JSON.stringify({
          product_id: productId,
          list_id: 1,
          product_amount: Number(values.get("amount")) * conversion,
          qu_id: product.qu_id_purchase,
        }),
      });
    });
    if (success) form.reset();
  }

  async function createProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const unitId = Number(values.get("quantity_unit_id"));
    const locationId = Number(values.get("location_id"));
    const success = await perform(async () => {
      let productGroupId: number | undefined;
      const category = stringValue(values.get("imported_category")).trim();
      if (category) {
        const existingGroup = (data.productGroups ?? []).find(
          (group) =>
            stringValue(group.name).trim().toLocaleLowerCase("es-AR") ===
            category.toLocaleLowerCase("es-AR"),
        );
        if (existingGroup) {
          productGroupId = numberValue(existingGroup.id);
        } else {
          const createdGroup = asEntity(
            await apiRequest("objects/product_groups", {
              method: "POST",
              body: JSON.stringify({ name: category, active: 1 }),
            }),
          );
          productGroupId = numberValue(
            createdGroup.created_object_id ?? createdGroup.id,
          );
        }
      }

      const product = asEntity(await apiRequest("objects/products", {
        method: "POST",
        body: JSON.stringify({
          name: stringValue(values.get("name")).trim(),
          description: [
            values.get("imported_brand")
              ? `Marca: ${stringValue(values.get("imported_brand"))}`
              : "",
            stringValue(values.get("imported_description")),
          ]
            .filter(Boolean)
            .join("\n"),
          active: 1,
          location_id: locationId,
          default_consume_location_id: locationId,
          qu_id_purchase: unitId,
          qu_id_stock: unitId,
          min_stock_amount: 0,
          ...(productGroupId ? { product_group_id: productGroupId } : {}),
        }),
      }));
      const productId = numberValue(
        product.created_object_id ?? product.id,
      );
      const barcode = stringValue(values.get("imported_barcode"));
      if (barcode && productId) {
        await apiRequest("objects/product_barcodes", {
          method: "POST",
          body: JSON.stringify({
            product_id: productId,
            barcode,
          }),
        });
      }
    });
    if (success) {
      setCreatingProduct(false);
      form.reset();
    }
  }

  async function removeShoppingItem(item: Entity) {
    await perform(() =>
      apiRequest(`objects/shopping_list/${encodeURIComponent(stringValue(item.id))}`, {
        method: "DELETE",
      }),
    );
  }

  async function addMeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const success = await perform(() =>
      apiRequest("objects/meal_plan", {
        method: "POST",
        body: JSON.stringify({
          day: values.get("day"),
          type: "recipe",
          section_id: Number(values.get("section_id")),
          recipe_id: Number(values.get("recipe_id")),
          recipe_servings: Number(values.get("recipe_servings")),
        }),
      }),
    );
    if (success) form.reset();
  }

  async function removeMeal(item: Entity) {
    await perform(() =>
      apiRequest(`objects/meal_plan/${encodeURIComponent(stringValue(item.id))}`, {
        method: "DELETE",
      }),
    );
  }

  async function submitStockAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const values = new FormData(event.currentTarget);
    const productId = numberValue(dialog.product.id);
    const enteredAmount = Number(values.get("amount"));
    const selectedDialog = dialog;
    const success = await perform(async () => {
      const details =
        selectedDialog.action === "add"
          ? asEntity(await apiRequest(`stock/products/${productId}`))
          : {};
      const conversion =
        numberValue(details.qu_conversion_factor_purchase_to_stock) || 1;
      const stockAmount =
        selectedDialog.action === "add"
          ? enteredAmount * conversion
          : enteredAmount;
      const payload: Entity = { amount: stockAmount };
      if (selectedDialog.action === "add") {
        const dueDate = stringValue(values.get("best_before_date"));
        const price = stringValue(values.get("price"));
        const locationId = numberValue(values.get("location_id"));
        if (dueDate) payload.best_before_date = dueDate;
        if (price) payload.price = Number(price) / stockAmount;
        if (locationId) payload.location_id = locationId;
        payload.transaction_type = "purchase";
      }
      await apiRequest(`stock/products/${productId}/${selectedDialog.action}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (selectedDialog.shoppingItem) {
        await apiRequest(
          `objects/shopping_list/${encodeURIComponent(stringValue(selectedDialog.shoppingItem.id))}`,
          { method: "PUT", body: JSON.stringify({ done: 1 }) },
        );
      }
    });
    if (success) setDialog(null);
  }

  async function cookRecipe(recipeId: number) {
    const recipeName = getRecipeName(recipeId, data.recipes);
    if (!window.confirm(`¿Registrar que cocinaste ${recipeName}? Se descontarán los ingredientes del inventario.`)) {
      return;
    }
    await perform(() =>
      apiRequest(`recipes/${recipeId}/consume`, { method: "POST" }),
    );
  }

  async function addMissingIngredients(recipeId: number) {
    const success = await perform(() =>
      apiRequest(`recipes/${recipeId}/add-not-fulfilled-products-to-shoppinglist`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    );
    if (success) setActiveTab(TABS.COMPRAS);
  }

  const remaining = data.shoppingList.filter((item) => numberValue(item.done) !== 1).length;

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl overflow-x-clip px-4 pb-28 pt-7 sm:px-8 sm:pt-10">
      <div className="mb-5 flex items-center gap-2 text-accent">
        <span className="flex size-8 items-center justify-center rounded-xl bg-accent text-white">
          <CookingPot size={17} strokeWidth={1.8} />
        </span>
        <span className="text-sm font-bold tracking-[-0.02em]">mi cocina</span>
        <button
          aria-label="Actualizar datos"
          className="ml-auto flex size-9 items-center justify-center rounded-full border border-line bg-white text-muted"
          disabled={busy || loading}
          onClick={() => void refresh()}
          type="button"
        >
          <ArrowRight className={cn(loading && "animate-pulse")} size={17} />
        </button>
      </div>

      {error && (
        <div
          className="mb-5 flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          role="alert"
        >
          <span>{error}</span>
          <button
            aria-label="Cerrar aviso"
            className="text-red-700"
            onClick={() => setError("")}
            type="button"
          >
            ×
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex min-h-[55vh] items-center justify-center text-muted">
          <LoaderCircle className="animate-spin" size={24} />
          <span className="ml-3 text-sm">Conectando con Grocy...</span>
        </div>
      ) : (
        <>
          {activeTab === TABS.INICIO && (
            <div className="space-y-6">
              <Header onLogout={() => void logout()} pending={busy} />
              <ShoppingCard
                data={data}
                busy={busy}
                onToggle={(item) => void toggleShoppingItem(item)}
                onNavigate={() => setActiveTab(TABS.COMPRAS)}
              />
              <TodayCard data={data} onNavigate={() => setActiveTab(TABS.SEMANA)} />
              <InventoryPreview
                data={data}
                onNavigate={() => setActiveTab(TABS.INVENTARIO)}
              />
              <KitchenSummary data={data} />
            </div>
          )}
          {activeTab === TABS.INVENTARIO && (
            <>
              <Header onLogout={() => void logout()} pending={busy} />
              <div className="mt-6">
                <InventoryView
                  data={data}
                  busy={busy}
                  onStockAction={(product, action) => setDialog({ product, action })}
                  onCreateProduct={() => setCreatingProduct(true)}
                />
              </div>
            </>
          )}
          {activeTab === TABS.COMPRAS && (
            <>
              <Header onLogout={() => void logout()} pending={busy} />
              <div className="mt-6">
                <ShoppingView
                  data={data}
                  busy={busy}
                  onToggle={(item) => void toggleShoppingItem(item)}
                  onAdd={(event) => void addShoppingItem(event)}
                  onRemove={(item) => void removeShoppingItem(item)}
                  onCreateProduct={() => setCreatingProduct(true)}
                  onBuy={(item) => {
                    const product = data.products.find(
                      (entry) => numberValue(entry.id) === numberValue(item.product_id),
                    );
                    if (product) {
                      setDialog({ product, action: "add", shoppingItem: item });
                    }
                  }}
                />
              </div>
            </>
          )}
          {activeTab === TABS.SEMANA && (
            <>
              <Header onLogout={() => void logout()} pending={busy} />
              <div className="mt-6">
                <WeekView
                  data={data}
                  busy={busy}
                  onAdd={(event) => void addMeal(event)}
                  onRemove={(item) => void removeMeal(item)}
                />
              </div>
            </>
          )}
          {activeTab === TABS.RECETAS && (
            <>
              <Header onLogout={() => void logout()} pending={busy} />
              <div className="mt-6">
                <RecipesView
                  data={data}
                  busy={busy}
                  onCook={(recipeId) => void cookRecipe(recipeId)}
                  onAddMissing={(recipeId) => void addMissingIngredients(recipeId)}
                />
              </div>
            </>
          )}
        </>
      )}

      <nav
        aria-label="Navegación principal"
        className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-stone-50/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-3xl items-center justify-around">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-w-14 flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold transition sm:min-w-16 sm:text-[11px]",
                  active ? "text-accent" : "text-stone-400 hover:text-foreground",
                )}
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                type="button"
              >
                <Icon size={19} strokeWidth={active ? 2.2 : 1.8} />
                {item.label}
                {item.id === TABS.COMPRAS && remaining > 0 && (
                  <span className="sr-only">{remaining} pendientes</span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {dialog && (
        <StockActionDialog
          action={dialog.action}
          busy={busy}
          data={data}
          onClose={() => setDialog(null)}
          onSubmit={(event) => void submitStockAction(event)}
          product={dialog.product}
        />
      )}
      {creatingProduct && (
        <ProductCreateDialog
          busy={busy}
          data={data}
          onClose={() => setCreatingProduct(false)}
          onSubmit={(event) => void createProduct(event)}
        />
      )}
    </main>
  );
}
