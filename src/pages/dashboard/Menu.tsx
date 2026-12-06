import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  ImagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Star,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ConfirmDialog,
  DashboardCard,
  EmptyState,
  ErrorState,
  Field,
  LoadingBlock,
  PageHeader,
  StatusPill,
} from "@/components/dashboard/ui";
import { useAuth } from "@/lib/auth/AuthProvider";
import {
  createCatalogItem,
  deleteCatalogItem,
  listCatalog,
  reorderCatalog,
  updateCatalogItem,
  uploadMenuImage,
  type CatalogItem,
  type CatalogItemDraft,
} from "@/lib/dashboard/assistantApi";
import { useSound } from "@/lib/sound";
import { cn } from "@/lib/utils";

type FormState = {
  id?: string;
  name: string;
  category: string;
  description: string;
  price: string;
  currency: string;
  tags: string;
  featured: boolean;
  available: boolean;
  image_url: string | null;
};

const EMPTY_FORM: FormState = {
  name: "",
  category: "",
  description: "",
  price: "",
  currency: "KES",
  tags: "",
  featured: false,
  available: true,
  image_url: null,
};

function money(cents: number | null, currency: string): string {
  if (cents == null) return "Price on request";
  return `${currency} ${new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 2,
  }).format(cents / 100)}`;
}

function toForm(item: CatalogItem): FormState {
  return {
    id: item.id,
    name: item.name,
    category: item.category ?? "",
    description: item.description ?? "",
    price:
      item.price_cents == null ? "" : String(item.price_cents / 100),
    currency: item.currency || "KES",
    tags: item.tags.join(", "),
    featured: item.featured === true,
    available: item.available,
    image_url: item.image_url ?? null,
  };
}

function toDraft(form: FormState, sortOrder: number): CatalogItemDraft {
  const priceValue = Number.parseFloat(form.price.replace(/[^0-9.]/g, ""));
  return {
    category: form.category.trim() || null,
    name: form.name.trim().slice(0, 200),
    description: form.description.trim() || null,
    price_cents: Number.isFinite(priceValue)
      ? Math.round(priceValue * 100)
      : null,
    currency: (form.currency || "KES").toUpperCase().slice(0, 8),
    tags: form.tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean),
    allergens: [],
    duration_minutes: null,
    available: form.available,
    sort_order: sortOrder,
    featured: form.featured,
    image_url: form.image_url,
  };
}

function SortableRow({
  item,
  onEdit,
  onDelete,
}: {
  item: CatalogItem;
  onEdit: (item: CatalogItem) => void;
  onDelete: (item: CatalogItem) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-2 rounded-xl border border-stone-200 bg-white p-2.5",
        isDragging && "z-10 shadow-lg ring-1 ring-stone-300",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Reorder ${item.name}`}
        className="flex h-9 w-7 shrink-0 cursor-grab touch-none items-center justify-center rounded text-stone-300 hover:text-stone-500 active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" aria-hidden="true" />
      </button>
      {item.image_url ? (
        <img
          src={item.image_url}
          alt=""
          loading="lazy"
          className="h-12 w-12 shrink-0 rounded-lg object-cover"
        />
      ) : (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
          <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-semibold text-stone-950">
            {item.name}
          </p>
          {item.featured ? (
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400"
              aria-label="Featured"
            />
          ) : null}
        </div>
        <p className="text-[11px] text-stone-500">
          {item.category?.trim() || "Uncategorised"} · {money(item.price_cents, item.currency)}
        </p>
      </div>
      {!item.available ? (
        <StatusPill tone="danger">Hidden</StatusPill>
      ) : null}
      <button
        type="button"
        onClick={() => onEdit(item)}
        aria-label={`Edit ${item.name}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
      >
        <Pencil className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onDelete(item)}
        aria-label={`Delete ${item.name}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

export default function Menu() {
  const { activeMembership } = useAuth();
  const businessId = activeMembership?.business_id;
  const { play } = useSound();

  const query = useQuery<CatalogItem[]>({
    queryKey: ["dashboard", "catalog", businessId],
    queryFn: () => listCatalog(businessId as string),
    enabled: Boolean(businessId),
  });

  const [items, setItems] = useState<CatalogItem[]>([]);
  const [queryText, setQueryText] = useState("");
  const [category, setCategory] = useState("All");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState<CatalogItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (query.data) setItems(query.data);
  }, [query.data]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) set.add(item.category?.trim() || "Uncategorised");
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filtered = useMemo(() => {
    const needle = queryText.trim().toLowerCase();
    return items.filter((item) => {
      const itemCategory = item.category?.trim() || "Uncategorised";
      if (category !== "All" && itemCategory !== category) return false;
      if (!needle) return true;
      return [item.name, item.category ?? "", item.description ?? "", ...item.tags]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [items, category, queryText]);

  const dragEnabled = category === "All" && !queryText.trim();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  function openCreate() {
    setForm({
      ...EMPTY_FORM,
      currency: items[0]?.currency ?? "KES",
      category: category === "All" ? "" : category,
    });
    setFormOpen(true);
  }

  function openEdit(item: CatalogItem) {
    setForm(toForm(item));
    setFormOpen(true);
  }

  async function refresh() {
    await query.refetch();
  }

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || String(active.id) === String(over.id)) return;
    const oldIndex = items.findIndex((item) => item.id === String(active.id));
    const newIndex = items.findIndex((item) => item.id === String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;

    const next = arrayMove(items, oldIndex, newIndex);
    setItems(next);
    play("tap");
    try {
      await reorderCatalog(
        next.map((item, index) => ({ id: item.id, sort_order: index })),
      );
      toast.success("Menu order saved");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not save the order.",
      );
      await refresh();
    }
  }

  async function handleImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!businessId || !file) return;
    setUploading(true);
    try {
      const url = await uploadMenuImage(businessId, file);
      setForm((current) => ({ ...current, image_url: url }));
      toast.success("Photo uploaded");
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not upload the photo.",
      );
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleSave() {
    if (!businessId) return;
    if (!form.name.trim()) {
      toast.error("Add a name for this item.");
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        const current = items.find((item) => item.id === form.id);
        await updateCatalogItem(
          form.id,
          toDraft(form, current?.sort_order ?? items.length),
        );
        toast.success("Item updated");
      } else {
        await createCatalogItem(businessId, toDraft(form, items.length));
        toast.success("Item added");
      }
      setFormOpen(false);
      await refresh();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not save the item.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteCatalogItem(deleting.id);
      toast.success("Item deleted");
      setDeleting(null);
      await refresh();
    } catch (caught) {
      toast.error(
        caught instanceof Error ? caught.message : "Could not delete the item.",
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  if (!businessId) {
    return (
      <DashboardCard>
        <EmptyState
          icon={UtensilsCrossed}
          title="No business selected"
          description="This account is not linked to a business yet."
        />
      </DashboardCard>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Menu"
        description="Photos, categories, featured dishes, and the order guests see."
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              className="h-10 gap-2 bg-white"
              onClick={() => void refresh()}
              disabled={query.isFetching}
            >
              <RefreshCw
                className={cn("h-4 w-4", query.isFetching && "animate-spin")}
                aria-hidden="true"
              />
              Refresh
            </Button>
            <Button
              type="button"
              className="h-10 gap-2 bg-stone-900 text-white hover:bg-stone-800"
              onClick={openCreate}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add item
            </Button>
          </>
        }
      />

      <DashboardCard className="space-y-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
            aria-hidden="true"
          />
          <Input
            value={queryText}
            onChange={(event) => setQueryText(event.target.value)}
            placeholder="Search items…"
            aria-label="Search menu items"
            className="h-11 pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCategory("All")}
            aria-pressed={category === "All"}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
              category === "All"
                ? "border-stone-900 bg-stone-900 text-white"
                : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
            )}
          >
            All
            <span className="text-[10px] opacity-70">{items.length}</span>
          </button>
          {categories.map((name) => {
            const active = category === name;
            const count = items.filter(
              (item) => (item.category?.trim() || "Uncategorised") === name,
            ).length;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setCategory(name)}
                aria-pressed={active}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold",
                  active
                    ? "border-stone-900 bg-stone-900 text-white"
                    : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50",
                )}
              >
                {name}
                <span className="text-[10px] opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
        {!dragEnabled ? (
          <p className="text-[11px] text-stone-400">
            Clear the search and choose “All” to drag items into a new order.
          </p>
        ) : null}
      </DashboardCard>

      {query.isPending ? (
        <LoadingBlock rows={5} />
      ) : query.isError ? (
        <DashboardCard>
          <ErrorState
            title="Couldn't load the menu"
            description={
              query.error instanceof Error
                ? query.error.message
                : "Check your connection and try again."
            }
            onRetry={() => void refresh()}
          />
        </DashboardCard>
      ) : items.length === 0 ? (
        <DashboardCard>
          <EmptyState
            icon={UtensilsCrossed}
            title="No menu items yet"
            description="Add your first dish so guests can browse and order."
            action={
              <Button
                type="button"
                className="h-10 gap-2 bg-stone-900 text-white hover:bg-stone-800"
                onClick={openCreate}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add item
              </Button>
            }
          />
        </DashboardCard>
      ) : filtered.length === 0 ? (
        <DashboardCard>
          <EmptyState
            icon={Search}
            title="No matching items"
            description="Try another search or category."
          />
        </DashboardCard>
      ) : dragEnabled ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={(event) => void handleDragEnd(event)}
        >
          <SortableContext
            items={items.map((item) => item.id)}
            strategy={verticalListSortingStrategy}
          >
            <ul className="space-y-2">
              {items.map((item) => (
                <SortableRow
                  key={item.id}
                  item={item}
                  onEdit={openEdit}
                  onDelete={setDeleting}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      ) : (
        <ul className="space-y-2">
          {filtered.map((item) => (
            <li
              key={item.id}
              className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white p-2.5"
            >
              {item.image_url ? (
                <img
                  src={item.image_url}
                  alt=""
                  loading="lazy"
                  className="h-12 w-12 shrink-0 rounded-lg object-cover"
                />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-400">
                  <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-stone-950">
                  {item.name}
                </p>
                <p className="text-[11px] text-stone-500">
                  {item.category?.trim() || "Uncategorised"} ·{" "}
                  {money(item.price_cents, item.currency)}
                </p>
              </div>
              {item.featured ? (
                <StatusPill tone="warning">Featured</StatusPill>
              ) : null}
              <button
                type="button"
                onClick={() => openEdit(item)}
                aria-label={`Edit ${item.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-100 hover:text-stone-700"
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setDeleting(item)}
                aria-label={`Delete ${item.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-400 hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90svh] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit item" : "Add item"}</DialogTitle>
            <DialogDescription>
              Changes appear on the guest menu immediately after saving.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex items-center gap-3">
              {form.image_url ? (
                <div className="relative">
                  <img
                    src={form.image_url}
                    alt=""
                    className="h-20 w-20 rounded-xl object-cover"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setForm((current) => ({ ...current, image_url: null }))
                    }
                    aria-label="Remove photo"
                    className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-stone-900 text-white"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <span className="flex h-20 w-20 items-center justify-center rounded-xl bg-stone-100 text-stone-400">
                  <UtensilsCrossed className="h-7 w-7" aria-hidden="true" />
                </span>
              )}
              <div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(event) => void handleImage(event)}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 gap-2 bg-white"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus className="h-4 w-4" aria-hidden="true" />
                  {uploading ? "Uploading…" : form.image_url ? "Replace photo" : "Add photo"}
                </Button>
                <p className="mt-1 text-[11px] text-stone-400">
                  PNG, JPEG, or WebP up to 2 MB.
                </p>
              </div>
            </div>

            <Field label="Name" htmlFor="menu-name">
              <Input
                id="menu-name"
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="Grilled kingfish"
                className="h-11"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Category" htmlFor="menu-category">
                <Input
                  id="menu-category"
                  list="menu-categories"
                  value={form.category}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      category: event.target.value,
                    }))
                  }
                  placeholder="Mains"
                  className="h-11"
                />
                <datalist id="menu-categories">
                  {categories
                    .filter((name) => name !== "Uncategorised")
                    .map((name) => (
                      <option key={name} value={name} />
                    ))}
                </datalist>
              </Field>
              <Field label="Price" htmlFor="menu-price" hint="Use the guest currency.">
                <div className="flex gap-2">
                  <Input
                    id="menu-price"
                    inputMode="decimal"
                    value={form.price}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        price: event.target.value,
                      }))
                    }
                    placeholder="1250"
                    className="h-11"
                  />
                  <Input
                    aria-label="Currency"
                    value={form.currency}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        currency: event.target.value.toUpperCase(),
                      }))
                    }
                    className="h-11 w-20"
                  />
                </div>
              </Field>
            </div>

            <Field label="Description" htmlFor="menu-description">
              <textarea
                id="menu-description"
                value={form.description}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                rows={3}
                placeholder="Fresh catch, lime, coconut rice…"
                className="w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400"
              />
            </Field>

            <Field
              label="Tags"
              htmlFor="menu-tags"
              hint="Comma separated, e.g. popular, vegetarian."
            >
              <Input
                id="menu-tags"
                value={form.tags}
                onChange={(event) =>
                  setForm((current) => ({ ...current, tags: event.target.value }))
                }
                placeholder="popular, vegetarian"
                className="h-11"
              />
            </Field>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 px-3 py-2.5 text-sm">
                <span className="font-medium text-stone-800">Featured</span>
                <input
                  type="checkbox"
                  checked={form.featured}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      featured: event.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-stone-300"
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 px-3 py-2.5 text-sm">
                <span className="font-medium text-stone-800">Available</span>
                <input
                  type="checkbox"
                  checked={form.available}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      available: event.target.checked,
                    }))
                  }
                  className="h-4 w-4 rounded border-stone-300"
                />
              </label>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 bg-white"
              onClick={() => setFormOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-11 bg-stone-900 text-white hover:bg-stone-800"
              onClick={() => void handleSave()}
              disabled={saving}
            >
              {saving ? "Saving…" : form.id ? "Save changes" : "Add item"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title="Delete menu item"
        description={`Remove “${deleting?.name ?? "this item"}” from the guest menu? This cannot be undone.`}
        confirmLabel="Delete"
        busy={deleteBusy}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
