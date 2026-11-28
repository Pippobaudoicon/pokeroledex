import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useQueryClient } from "@tanstack/react-query";
import { Ban, ChevronDown, Copy, GripVertical, Lock, MapPin, Sparkles, Swords, Tag, Unlock, X } from "lucide-react";
import type * as T from "../../../shared/types";
import { generationFor, isMythical } from "../../../shared/encounters";
import { apiFetch } from "@/api/client";
import { PokemonType, Rank, RankUpMethod } from "@/api/schemas";
import { HabitatPicker } from "@/components/HabitatPicker";
import { habitatName, normalizeHabitats, type SpecificHabitat } from "../../../shared/habitats";
import { button } from "@/components/kit/button";
import { Group } from "@/components/kit/List";
import { RankBadge, RankBall, TypeDot, TypePill } from "@/components/kit/Pills";
import { Sheet } from "@/components/kit/Sheet";
import { Sprite } from "@/components/kit/Sprite";
import { ShinyMark, shinyRing } from "@/components/kit/Shiny";
import { MenuItem } from "@/components/pokemon-sheet/actions";
import { useCampaignFilter } from "@/hooks/use-campaign-filter";
import { useScrollToDetail } from "@/hooks/use-scroll-to-detail";
import { useToast } from "@/hooks/use-toast";
import { getTotalStat } from "@/lib/stats";
import { cn, formatEnumName } from "@/lib/utils";
import { defaultSettings, EncounterContext, type EncounterEntry, isShiny, rollShiny } from "./encounter-context";
import { EncounterDetails } from "./EncounterDetails";
import { ChoiceGroup, CollapsibleGroup, Field, fieldClass, GeneratorEmpty, ToggleField } from "./fields";

export const EncounterGenerator = () => {
  const {
    entries,
    setEntries,
    history,
    setHistory,
    banned,
    settings,
    setSettings,
    isGenerating,
    setIsGenerating,
    setStatus,
  } = React.useContext(EncounterContext);
  const { state: campaignFilter } = useCampaignFilter();
  const { toast } = useToast();
  const locked = entries.filter((entry) => entry.locked);
  const count = settings.numberToGenerate ?? 1;
  const filterSummary =
    [
      (settings.types ?? []).map(formatEnumName).join(", "),
      settings.generations?.length ? `Gen ${settings.generations.join(", ")}` : "",
      (settings.habitats ?? []).map(habitatName).join(", "),
      (settings.ranks ?? []).map(formatEnumName).join(", "),
    ]
      .filter(Boolean)
      .join(" · ") || "Any species";
  const generate = async () => {
    const seed = Date.now();
    setSettings({ ...settings, seed });
    if (locked.length >= count) {
      setStatus(`${locked.length} locked Pokémon retained. Unlock one or increase the count to generate more.`);
      return;
    }
    setIsGenerating(true);
    setStatus("Generating encounter…");
    try {
      const pokemon = await apiFetch<T.Pokemon[]>({
        url: "/pokemon/encounter",
        method: "post",
        body: {
          ...settings,
          seed,
          numberToGenerate: count - locked.length,
          campaignIds: campaignFilter.campaignIds,
          includeCore: campaignFilter.includeCore,
          excludedTemplateIds: [
            ...new Set([
              ...history.map((species) => species.id),
              ...banned.map((species) => species.id),
              ...(!settings.allowDuplicates ? locked.map((entry) => entry.pokemon.pokemonTemplateId) : []),
            ]),
          ],
        } satisfies T.GenerateEncounterBody,
      });
      const next = [...locked, ...pokemon.map((pokemon) => ({ pokemon, locked: false, shinyRoll: rollShiny() }))];
      setEntries(next);
      setHistory([...new Map(next.map((entry) => [entry.pokemon.pokemonTemplateId, entry.pokemon.pokemonTemplate])).values()]);
      setStatus(
        `${next.length} of ${count} Pokémon · Seed ${seed}${next.length < count ? " · Broaden filters or remove entries from history or the banned list to find more." : ""}`,
      );
    } catch {
      setStatus("Generation failed. Your current encounter has been kept.");
      toast({ title: "Failed to generate encounter", description: "Please try again." });
    } finally {
      setIsGenerating(false);
    }
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        generate();
      }}
    >
      <fieldset disabled={isGenerating} className="flex min-w-0 flex-col gap-6">
        <CollapsibleGroup
          title="Encounter settings"
          summary={`${count} Pokémon${settings.name?.trim() ? ` · ${settings.name.trim()}` : ""}`}
        >
          <div className="flex flex-col gap-4 p-3">
            <Field label="Number to generate" hint="Generate between 1 and 12 Pokémon.">
              <input
                type="number"
                min={1}
                max={12}
                value={count}
                onChange={(event) => setSettings({ ...settings, numberToGenerate: Number(event.target.value) })}
                className={fieldClass}
              />
            </Field>
            <Field label="Pokémon name" hint="Separate names with commas; partial names work too.">
              <input
                value={settings.name}
                placeholder="Eevee, Charmander, Graveler…"
                onChange={(event) => setSettings({ ...settings, name: event.target.value })}
                className={fieldClass}
              />
            </Field>
          </div>
        </CollapsibleGroup>
        <CollapsibleGroup title="Species filters" summary={filterSummary} footer="Leave a group empty to include any matching Pokémon.">
          <ChoiceGroup
            label="Types"
            options={Object.values(PokemonType)
              .filter((type): type is T.PokemonType => type !== "TYPELESS" && type !== "VARIES")
              .map((type) => ({ value: type, label: formatEnumName(type), icon: <TypeDot type={type} className="size-5" /> }))}
            selected={settings.types ?? []}
            onChange={(types) => setSettings({ ...settings, types })}
          />
          <ChoiceGroup
            label="Generations"
            options={Array.from({ length: 9 }, (_, index) => ({ value: String(index + 1), label: `Generation ${index + 1}` }))}
            selected={(settings.generations ?? []).map(String)}
            onChange={(generations) => setSettings({ ...settings, generations: generations.map(Number) })}
          />
          <HabitatPicker
            collapsible
            selected={settings.habitats ?? []}
            onChange={(habitats) => setSettings({ ...settings, habitats })}
          />
          <ChoiceGroup
            label="Recommended ranks"
            options={Object.values(Rank).map((rank) => ({ value: rank, label: formatEnumName(rank), icon: <RankBall rank={rank} /> }))}
            selected={settings.ranks ?? []}
            onChange={(ranks) => setSettings({ ...settings, ranks })}
          />
        </CollapsibleGroup>
        <CollapsibleGroup title="Encounter rules">
          <div className="flex flex-col gap-4 p-3">
            <Field label="Legendaries">
              <select
                value={settings.includeLegendary}
                onChange={(event) => setSettings({ ...settings, includeLegendary: event.target.value as T.LegendaryFilter })}
                className={fieldClass}
              >
                <option value="NONE">No legendaries</option>
                <option value="ALL">Include legendaries</option>
                <option value="ONLY">Only legendaries</option>
              </select>
            </Field>
            <Field label="Fossils">
              <select
                value={settings.fossils}
                onChange={(event) => setSettings({ ...settings, fossils: event.target.value as T.GenerateEncounterBody["fossils"] })}
                className={fieldClass}
              >
                <option value="NONE">No fossils</option>
                <option value="ALL">Include fossils</option>
                <option value="ONLY">Only fossils</option>
              </select>
            </Field>
            <Field label="Rank-up method">
              <select
                value={settings.rankUpMethod}
                onChange={(event) => setSettings({ ...settings, rankUpMethod: event.target.value as T.RankUpMethod })}
                className={fieldClass}
              >
                {Object.values(RankUpMethod).map((method) => (
                  <option key={method} value={method}>
                    {formatEnumName(method)}
                  </option>
                ))}
              </select>
            </Field>
            <div>
              {(
                [
                  ["rankOrBelow", "Recommended rank or lower"],
                  ["includeMythical", "Include mythical"],
                  ["excludeForms", "Exclude form variants"],
                  ["allowDuplicates", "Allow duplicate Pokémon"],
                  ["excludeStarters", "Exclude starter families"],
                ] as const
              ).map(([key, label]) => (
                <ToggleField
                  key={key}
                  label={label}
                  checked={settings[key] === true}
                  onChange={(checked) => setSettings({ ...settings, [key]: checked })}
                />
              ))}
            </div>
          </div>
        </CollapsibleGroup>
        {/* Must be a direct fieldset child so it stays pinned across the whole form. */}
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-10 -mx-2 -mt-2 -mb-4 bg-canvas/90 px-2 py-2 backdrop-blur-xl lg:bottom-0">
          <button
            type="submit"
            disabled={isGenerating || !Number.isInteger(count) || count < 1 || count > 12}
            className={cn(button({ variant: "filled" }), "w-full")}
          >
            {isGenerating ? "Generating…" : "Generate encounter"}
          </button>
        </div>
        <button
          type="button"
          disabled={isGenerating}
          className={button({ variant: "gray" })}
          onClick={() => {
            setSettings(defaultSettings());
            setEntries([]);
            setHistory([]);
            setStatus("Filters reset. Choose filters and generate an encounter.");
          }}
        >
          Reset filters
        </button>
      </fieldset>
    </form>
  );
};

const HabitatEditor = ({
  species,
  open,
  onOpenChange,
}: {
  species: T.PokemonTemplateSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { setEntries, setHistory, setBanned } = React.useContext(EncounterContext);
  const client = useQueryClient();
  const { toast } = useToast();
  const [selected, setSelected] = React.useState<SpecificHabitat[]>([]);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => {
    if (open) setSelected(normalizeHabitats(species.habitats));
  }, [open, species.habitats]);
  const save = async () => {
    setSaving(true);
    try {
      const updated = await apiFetch<T.PokemonTemplate>({
        url: `/pokemon-templates/${encodeURIComponent(species.id)}/habitats`,
        method: "put",
        body: { habitats: selected },
      });
      const changes = { habitats: updated.habitats, habitatsEdited: updated.habitatsEdited };
      const patch = <S extends T.PokemonTemplateSummary>(other: S): S => (other.id === species.id ? { ...other, ...changes } : other);
      setEntries((entries) =>
        entries.map((entry) => ({ ...entry, pokemon: { ...entry.pokemon, pokemonTemplate: patch(entry.pokemon.pokemonTemplate) } })),
      );
      setHistory((history) => history.map(patch));
      setBanned((banned) => banned.map(patch));
      client.invalidateQueries({ predicate: (query) => query.queryKey[0] === "dex" || JSON.stringify(query.queryKey).includes("pokemon-templates") });
      toast({ title: `Habitats updated for ${species.name}` });
      onOpenChange(false);
    } catch {
      toast({ title: "Could not update habitats", description: "Only core Pokémon and your own campaign Pokémon can be changed." });
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Habitats · ${species.name}`}
      description="Pick whole macro habitats or specific habitats. Future encounters filtered by habitat use this list for every player."
      initialExpanded
    >
      <div className="flex flex-col gap-4 p-4">
        <Group>
          <HabitatPicker
            specificOnly
            selected={selected}
            onChange={(habitats) => setSelected(habitats as SpecificHabitat[])}
            description="Selecting a macro habitat adds all of its specific habitats."
          />
        </Group>
        <p className="text-footnote text-label-2">{selected.length ? `${selected.length} selected` : "No habitat selected"}</p>
        <button type="button" disabled={saving} onClick={save} className={button({ variant: "filled" })}>
          {saving ? "Saving…" : "Save habitats"}
        </button>
      </div>
    </Sheet>
  );
};

const EncounterCard = ({ entry, onDetails, showTyping }: { entry: EncounterEntry; onDetails: () => void; showTyping: boolean }) => {
  const { setEntries, setBanned, isGenerating, setStatus } = React.useContext(EncounterContext);
  const [rolling, setRolling] = React.useState(false);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [editingHabitats, setEditingHabitats] = React.useState(false);
  const [dragging, setDragging] = React.useState(false);
  React.useEffect(() => {
    if (!rolling) return;
    const timer = window.setTimeout(() => setRolling(false), 2000);
    return () => window.clearTimeout(timer);
  }, [rolling]);
  const { pokemon } = entry;
  const species = pokemon.pokemonTemplate;
  const shiny = isShiny(entry);
  const update = (changes: Partial<EncounterEntry>) =>
    setEntries((entries) => entries.map((other) => (other.pokemon.id === pokemon.id ? { ...other, ...changes } : other)));
  const ban = () => {
    setBanned((banned) => (banned.some((other) => other.id === species.id) ? banned : [...banned, species]));
    setEntries((entries) => entries.filter((other) => other.pokemon.pokemonTemplateId !== species.id));
    setStatus(`${species.name} is banned from the generator until you remove it from the banned list.`);
  };
  const moveTo = (index: (entries: EncounterEntry[]) => number) =>
    setEntries((entries) => {
      const from = entries.findIndex((other) => other.pokemon.id === pokemon.id);
      const to = index(entries);
      if (from < 0 || to < 0 || to >= entries.length || to === from) return entries;
      const next = [...entries];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
  return (
    <article
      aria-label={species.name}
      data-entry-id={pokemon.id}
      className={cn(
        "@container h-full min-w-0 overflow-hidden rounded-2xl bg-surface shadow-card",
        shiny && shinyRing,
        dragging && "opacity-70 ring-2 ring-tint",
      )}
    >
      <div className="flex h-full flex-col gap-2 p-2 @[220px]:p-3">
        <div className="flex items-center justify-between gap-1">
          <div className="flex min-w-0 items-center">
            <button
              type="button"
              disabled={isGenerating}
              aria-label={`Reorder ${species.name}`}
              aria-description="Drag, or use the arrow keys, to change the order in Encounter details."
              title="Drag to reorder"
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                setDragging(true);
              }}
              onPointerMove={(event) => {
                if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
                const targetId = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-entry-id]")?.dataset.entryId;
                if (targetId && targetId !== pokemon.id) moveTo((entries) => entries.findIndex((other) => other.pokemon.id === targetId));
              }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
              onLostPointerCapture={() => setDragging(false)}
              onKeyDown={(event) => {
                const delta = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
                if (!delta) return;
                event.preventDefault();
                moveTo((entries) => entries.findIndex((other) => other.pokemon.id === pokemon.id) + delta);
              }}
              className="-ml-1 grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-full text-label-2 hover:bg-fill hover:text-tint active:cursor-grabbing disabled:opacity-40"
            >
              <GripVertical aria-hidden className="size-4" />
            </button>
            <p className="text-footnote text-label-2 tabular-nums">#{species.dexID || String(species.number).padStart(4, "0")}</p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isGenerating}
              aria-pressed={entry.locked}
              aria-label={`${entry.locked ? "Unlock" : "Lock"} ${species.name}`}
              title={entry.locked ? "Unlock" : "Lock"}
              onClick={() => update({ locked: !entry.locked })}
              className={button({ variant: entry.locked ? "tinted" : "gray", size: "icon" })}
            >
              {entry.locked ? <Lock aria-hidden className="size-4" /> : <Unlock aria-hidden className="size-4" />}
            </button>
            <button
              type="button"
              disabled={isGenerating}
              aria-label={`Remove ${species.name}`}
              title={`Remove ${species.name}`}
              onClick={() => setEntries((entries) => entries.filter((other) => other.pokemon.id !== pokemon.id))}
              className={button({ variant: "destructive", size: "icon" })}
            >
              <X aria-hidden className="size-4" />
            </button>
          </div>
        </div>
        <div className="flex items-start gap-1 @[220px]:items-center @[220px]:gap-2">
          <Sprite image={species.image} set="book" shiny={shiny} className="size-10 shrink-0 @[220px]:size-16" />
          <div className="w-full min-w-0 flex-1">
            <h3 className="text-subhead font-semibold break-words">{species.name}</h3>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <RankBadge rank={pokemon.rank} />
          {showTyping && species.types.map((type) => <TypePill key={type} type={type} size="sm" />)}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-footnote text-label-2">
          <span>Gen {generationFor(species.number) ?? "—"}</span>
          {isMythical(species.number) ? <span>Mythical</span> : species.legendary && <span>Legendary</span>}
          {shiny && <ShinyMark />}
        </div>
        <p className="line-clamp-2 text-footnote text-label-2" title={species.habitats.map(habitatName).join(", ") || "No habitat listed"}>
          {species.habitats.map(habitatName).join(", ") || "No habitat listed"}
        </p>
        <PopoverPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <PopoverPrimitive.Trigger
            aria-label={`Actions for ${species.name}`}
            title="Actions"
            className={cn(button({ variant: "tinted" }), "mt-auto w-full")}
          >
            <ChevronDown aria-hidden className="size-4" />
          </PopoverPrimitive.Trigger>
          <PopoverPrimitive.Portal>
            <PopoverPrimitive.Content
              align="center"
              sideOffset={6}
              collisionPadding={8}
              className="z-50 w-60 overflow-hidden rounded-xl border border-hairline bg-surface/95 shadow-float backdrop-blur-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 [--tw-duration:150ms]"
            >
              <MenuItem
                icon={<Swords />}
                onClick={() => {
                  setMenuOpen(false);
                  onDetails();
                }}
              >
                Show encounter
              </MenuItem>
              <MenuItem
                icon={<Ban />}
                destructive
                disabled={isGenerating}
                onClick={() => {
                  setMenuOpen(false);
                  ban();
                }}
              >
                Ban from generator
              </MenuItem>
              <MenuItem
                icon={<MapPin />}
                onClick={() => {
                  setMenuOpen(false);
                  setEditingHabitats(true);
                }}
              >
                Edit habitat
              </MenuItem>
              <MenuItem
                icon={<Sparkles />}
                disabled={shiny || rolling || isGenerating}
                onClick={() => {
                  update({ shinyRoll: rollShiny() });
                  setRolling(true);
                }}
              >
                <span className="flex flex-col py-1.5">
                  <span>{shiny ? "Shiny!" : "Roll shiny"}</span>
                  <span className="text-footnote text-label-2 tabular-nums" aria-live="polite">
                    {entry.shinyRoll[0]} + {entry.shinyRoll[1]}
                    {rolling ? ` = ${entry.shinyRoll[0] + entry.shinyRoll[1]}` : ""}
                  </span>
                </span>
              </MenuItem>
            </PopoverPrimitive.Content>
          </PopoverPrimitive.Portal>
        </PopoverPrimitive.Root>
        <HabitatEditor species={species} open={editingHabitats} onOpenChange={setEditingHabitats} />
      </div>
    </article>
  );
};

const SpeciesListSheet = ({
  label,
  title,
  description,
  empty,
  removeLabel,
  clearLabel,
  list,
  setList,
}: {
  label: string;
  title: string;
  description: string;
  empty: string;
  removeLabel: string;
  clearLabel: string;
  list: T.PokemonTemplateSummary[];
  setList: (list: T.PokemonTemplateSummary[]) => void;
}) => {
  const { isGenerating } = React.useContext(EncounterContext);
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={button({ variant: "gray", size: "sm" })}>
        {label} ({list.length})
      </button>
      <Sheet open={open} onOpenChange={setOpen} title={title} description={description} initialExpanded>
        <div className="flex flex-col gap-4 p-4">
          <Group>
            {list.length === 0 ? (
              <p className="p-4 text-subhead text-label-2">{empty}</p>
            ) : (
              <ul>
                {list.map((species) => (
                  <li key={species.id} className="flex items-center gap-3 border-b border-hairline px-3 py-2 last:border-b-0">
                    <Sprite image={species.image} set="box" className="h-14 w-17" />
                    <div className="min-w-0 flex-1">
                      <span className="block text-body font-medium">{species.name}</span>
                      <span className="text-footnote text-label-2">{species.types.map(formatEnumName).join(" · ")}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isGenerating}
                      aria-label={`Remove ${species.name} from ${removeLabel}`}
                      onClick={() => setList(list.filter((other) => other.id !== species.id))}
                      className={button({ variant: "destructive", size: "icon" })}
                    >
                      <X aria-hidden className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Group>
          <button
            type="button"
            disabled={isGenerating || list.length === 0}
            onClick={() => setList([])}
            className={button({ variant: "destructive" })}
          >
            {clearLabel}
          </button>
        </div>
      </Sheet>
    </>
  );
};

const EncounterHistory = () => {
  const { history, setHistory } = React.useContext(EncounterContext);
  return (
    <SpeciesListSheet
      label="History"
      title="Encounter history"
      description="Pokémon from the last encounter are excluded from the next roll. Remove an entry to allow it again."
      empty="No Pokémon in history."
      removeLabel="history"
      clearLabel="Clear history"
      list={history}
      setList={setHistory}
    />
  );
};

const BannedSpecies = () => {
  const { banned, setBanned } = React.useContext(EncounterContext);
  return (
    <SpeciesListSheet
      label="Banned"
      title="Banned Pokémon"
      description="Banned Pokémon are never generated until you remove them. The list is cleared when you leave the Generators page."
      empty="No banned Pokémon."
      removeLabel="the banned list"
      clearLabel="Clear banned list"
      list={banned}
      setList={setBanned}
    />
  );
};

export const GeneratedEncounterList = ({
  showTyping,
  onShowTypingChange,
}: {
  showTyping: boolean;
  onShowTypingChange: (showTyping: boolean) => void;
}) => {
  const { entries, status, selectedId, setSelectedId } = React.useContext(EncounterContext);
  // Sorted so reordering cards doesn't scroll the page.
  const resultsRef = useScrollToDetail(entries.map((entry) => entry.pokemon.id).sort().join(",") || undefined);
  const { toast } = useToast();
  const copy = async () => {
    const lines = entries.map(({ pokemon, shinyRoll }) => {
      const species = pokemon.pokemonTemplate;
      return `${species.name} (#${species.number}) | Rank ${pokemon.rank} | Types: ${species.types.join(", ")} | Habitat: ${species.habitats.map(habitatName).join(", ")} | HP: ${pokemon.currentHp}/${species.baseHp + getTotalStat(pokemon, "vitality")}${shinyRoll.every((die) => die === 20) ? " | SHINY" : ""}`;
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      toast({ title: "Encounter copied" });
    } catch {
      toast({ title: "Could not copy encounter", description: "Select the encounter text and copy it manually." });
    }
  };
  return (
    <section ref={resultsRef} aria-label="Generated encounter" className="@container min-w-0 scroll-mt-16">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-headline font-semibold">Generated encounter</h2>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={showTyping}
            onClick={() => onShowTypingChange(!showTyping)}
            className={button({ variant: showTyping ? "tinted" : "gray", size: "sm" })}
          >
            <Tag aria-hidden className="size-3.5" />
            Typing
          </button>
          <EncounterHistory />
          <BannedSpecies />
          <button type="button" disabled={entries.length === 0} onClick={copy} className={button({ variant: "gray", size: "sm" })}>
            <Copy aria-hidden className="size-3.5" />
            Copy
          </button>
        </div>
      </div>
      <p role="status" className="mb-4 text-footnote text-label-2">
        {status}
      </p>
      {entries.length === 0 ? (
        <GeneratorEmpty
          title="No encounter yet"
          description="Choose your filters and generate an encounter. Broaden the filters if nothing matches."
        />
      ) : (
        <div className="grid auto-rows-fr grid-cols-2 items-stretch gap-2 @[480px]:grid-cols-3 @[640px]:grid-cols-4 @[640px]:gap-3">
          {entries.map((entry) => (
            <EncounterCard key={entry.pokemon.id} entry={entry} showTyping={showTyping} onDetails={() => setSelectedId(entry.pokemon.id)} />
          ))}
        </div>
      )}
      <EncounterDetails selectedId={selectedId} onSelect={setSelectedId} showTyping={showTyping} />
    </section>
  );
};
