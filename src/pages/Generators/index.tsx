import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Plus } from "lucide-react";
import * as React from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type * as T from "../../../shared/types";
import { apiFetch } from "@/api/client";
import { useItemsControllerGenerate } from "@/api/components";
import { ItemCategory, ItemPocket } from "@/api/schemas";
import { ItemCard } from "@/components/ItemCard";
import { ItemImage } from "@/components/ItemImage";
import { button } from "@/components/kit/button";
import { Group } from "@/components/kit/List";
import { PageHeader } from "@/components/kit/PageHeader";
import { Segmented, segmentPanelProps } from "@/components/kit/Segmented";
import { Sheet } from "@/components/kit/Sheet";
import { useCampaignFilter } from "@/hooks/use-campaign-filter";
import { useScrollToDetail } from "@/hooks/use-scroll-to-detail";
import { useToast } from "@/hooks/use-toast";
import { useMe } from "@/layout/AppShell";
import { formatEnumName } from "@/lib/utils";
import { GeneratorContentProvider, useGeneratorContent } from "./context";
import { EncounterContext } from "./encounter-context";
import { EncounterGenerator, GeneratedEncounterList } from "./Encounters";
import { ChoiceGroup, Field, fieldClass, GeneratorEmpty } from "./fields";

type ItemSettings = Required<Omit<T.GenerateItemsBody, keyof T.SelectionBody>>;

const GeneratedItemList = () => {
  const { content } = useGeneratorContent();
  const client = useQueryClient();
  const { toast } = useToast();
  const me = useMe();
  const cities = useQuery({
    queryKey: ["cities"],
    queryFn: ({ signal }) => apiFetch<T.City[]>({ url: "/cities", method: "get", signal }),
  });
  const [selectedCities, setSelectedCities] = React.useState<Record<string, string>>({});
  const [detailItem, setDetailItem] = React.useState<T.Item | null>(null);
  const stock = useMutation({
    mutationFn: ({ cityId, item, count }: { cityId: string; item: T.Item; count: number }) =>
      apiFetch<T.City>({
        url: `/cities/${encodeURIComponent(cityId)}/stock`,
        method: "post",
        body: { itemId: item.id, quantity: count } satisfies T.CityStockBody,
      }),
    onSuccess: (city, { item, count }) => {
      client.setQueryData<T.City[]>(["cities"], (current) => current?.map((entry) => (entry.id === city.id ? city : entry)));
      toast({ title: `Added ${count} × ${item.name} to ${city.name}` });
    },
    onError: () => toast({ title: "The item could not be added to the city", description: "Please try again." }),
  });
  const leaderCities = cities.data?.filter((city) => city.members[0] === me.data?.email) ?? [];
  const items = (content ?? []).filter((entry): entry is T.Item => !("pokemonTemplate" in entry));
  const entries: { count: number; item: T.Item }[] = [];
  for (const item of items) {
    const entry = entries.find((entry) => entry.item.id === item.id);
    if (entry) entry.count += 1;
    else entries.push({ count: 1, item });
  }
  const resultsRef = useScrollToDetail(items.map((entry) => entry.id).join(",") || undefined);
  return (
    <section ref={resultsRef} aria-label="Generated items" className="min-w-0 scroll-mt-16">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-headline font-semibold">Generated items</h2>
        <span className="text-footnote text-label-2" aria-live="polite">
          {items.length} items
        </span>
      </div>
      {entries.length === 0 ? (
        <GeneratorEmpty
          title="No items yet"
          description="Choose pockets or categories, then generate items for loot, rewards or a shopping list."
        />
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
          {entries.map(({ item, count }) => {
            const cityId = selectedCities[item.id] ?? leaderCities[0]?.id;
            return (
              <li key={item.id} className="flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-3 text-label shadow-card">
                <div className="flex min-w-0 items-center gap-3">
                  <ItemImage imageFileName={item.image} className="size-10 shrink-0" />
                  <p className="min-w-0 flex-1 text-subhead font-semibold break-words">
                    {count} × {item.name}
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  {cities.isLoading || me.isLoading ? (
                    <p role="status" className="text-footnote text-label-2">Loading your cities…</p>
                  ) : cities.isError || me.isError ? (
                    <p role="alert" className="text-footnote text-label-2">Your cities could not be loaded.</p>
                  ) : leaderCities.length && cityId ? (
                    <>
                      <label className="sr-only" htmlFor={`generated-item-city-${item.id}`}>City for {item.name}</label>
                      <select
                        id={`generated-item-city-${item.id}`}
                        value={cityId}
                        onChange={(event) => setSelectedCities((current) => ({ ...current, [item.id]: event.target.value }))}
                        className={fieldClass}
                      >
                        {leaderCities.map((city) => <option key={city.id} value={city.id}>{city.name}</option>)}
                      </select>
                      <button
                        type="button"
                        className={button({ variant: "tinted", size: "sm" })}
                        disabled={stock.isPending}
                        onClick={() => stock.mutate({ cityId, item, count })}
                      >
                        <Plus aria-hidden className="size-4" />Add to city
                      </button>
                    </>
                  ) : (
                    <p className="text-footnote text-label-2">You do not lead a city.</p>
                  )}
                  <button
                    type="button"
                    className={button({ variant: "gray", size: "sm" })}
                    onClick={() => setDetailItem(item)}
                  >
                    <Info aria-hidden className="size-4" />Details
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Sheet
        open={detailItem !== null}
        onOpenChange={(open) => !open && setDetailItem(null)}
        title={detailItem?.name ?? "Item details"}
      >
        {detailItem && <ItemCard item={detailItem} className="m-4 shadow-none" />}
      </Sheet>
    </section>
  );
};

const ItemGenerator = () => {
  const { setContent } = useGeneratorContent();
  const { state: campaignFilter } = useCampaignFilter();
  const [settings, setSettings] = React.useState<ItemSettings>({ seed: Date.now(), numberToGenerate: 1, categories: [], pockets: [] });
  const { toast } = useToast();
  const { mutate, isPending } = useItemsControllerGenerate({
    onSuccess: setContent,
    onError: () => toast({ title: "Items couldn’t be generated", description: "Please try again." }),
  });
  const generate = () => {
    const next = { ...settings, seed: Date.now() };
    setSettings(next);
    mutate({ body: { ...next, campaignIds: campaignFilter.campaignIds, includeCore: campaignFilter.includeCore } });
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        generate();
      }}
    >
      <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-6">
        <Group title="Item settings">
          <div className="p-3">
            <Field label="Number to generate" hint="Generate between 1 and 100 items.">
              <input
                type="number"
                min={1}
                max={100}
                value={settings.numberToGenerate}
                onChange={(event) => setSettings({ ...settings, numberToGenerate: Number(event.target.value) })}
                className={fieldClass}
              />
            </Field>
          </div>
        </Group>
        <Group title="Item filters">
          <ChoiceGroup
            label="Pockets"
            options={Object.values(ItemPocket).map((pocket) => ({ value: pocket, label: formatEnumName(pocket) }))}
            selected={settings.pockets}
            onChange={(pockets) => setSettings({ ...settings, pockets })}
          />
          <ChoiceGroup
            label="Categories"
            options={Object.values(ItemCategory).map((category) => ({ value: category, label: formatEnumName(category) }))}
            selected={settings.categories}
            onChange={(categories) => setSettings({ ...settings, categories })}
          />
        </Group>
        <button
          type="submit"
          disabled={
            isPending ||
            !Number.isInteger(settings.numberToGenerate) ||
            settings.numberToGenerate < 1 ||
            settings.numberToGenerate > 100
          }
          className={button({ variant: "filled" })}
        >
          {isPending ? "Generating…" : "Generate items"}
        </button>
      </fieldset>
    </form>
  );
};

const GeneratorPage = () => {
  const { generator } = useParams();
  const navigate = useNavigate();
  const active = generator === "items" ? "items" : "encounters";
  const { setContent } = useGeneratorContent();
  const [showTyping, setShowTyping] = React.useState(true);
  React.useEffect(() => {
    if (generator && generator !== active) navigate(`/generators/${active}`, { replace: true });
  }, [active, generator, navigate]);
  return (
    <div className="mx-auto max-w-7xl pb-8">
      <PageHeader title="Generators">
        <p className="text-subhead text-label-2">Build encounters and roll loot for your table.</p>
        <Segmented
          label="Generator"
          idPrefix="generator"
          options={[
            { value: "encounters", label: "Encounters" },
            { value: "items", label: "Items" },
          ]}
          value={active}
          onChange={(value) => {
            if (value !== active) {
              setContent(null);
              navigate(`/generators/${value}`);
            }
          }}
          className="mt-3 max-w-xl"
        />
      </PageHeader>
      <div {...segmentPanelProps("generator", active)} role="tabpanel" className="px-4 lg:px-8">
        <p className="mb-5 text-footnote text-label-2">
          Uses your active{" "}
          <Link to="/campaigns" className="rounded-sm text-tint hover:underline">
            campaign selection
          </Link>
          .
        </p>
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[352px_minmax(0,1fr)]">
          <div className="mx-auto w-full min-w-0 max-w-xl lg:mx-0 lg:max-w-none">
            {active === "encounters" ? (
              <EncounterGenerator />
            ) : active === "items" ? (
              <ItemGenerator />
            ) : null}
          </div>
          <div className="min-w-0">
            {active === "encounters" ? (
              <GeneratedEncounterList showTyping={showTyping} onShowTypingChange={setShowTyping} />
            ) : active === "items" ? (
              <GeneratedItemList />
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export const GeneratorsPage = () => {
  const { setBanned } = React.useContext(EncounterContext);
  React.useEffect(() => () => setBanned([]), [setBanned]);
  return (
    <GeneratorContentProvider>
      <GeneratorPage />
    </GeneratorContentProvider>
  );
};
