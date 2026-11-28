import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronUp, Plus, RotateCcw, X } from "lucide-react";
import type * as T from "../../../shared/types";
import { apiFetch } from "@/api/client";
import { usePokemonControllerFindAllMinimal } from "@/api/components";
import { Rank } from "@/api/schemas";
import { button } from "@/components/kit/button";
import { Picker } from "@/components/kit/Picker";
import { Segmented, segmentPanelProps } from "@/components/kit/Segmented";
import { Sheet } from "@/components/kit/Sheet";
import { Sprite } from "@/components/kit/Sprite";
import { ShinyMark } from "@/components/kit/Shiny";
import { PokemonProvider, StaticPokemonProvider } from "@/components/pokemon-sheet/context";
import type { SheetFight } from "@/components/pokemon-sheet/fight";
import { hasStatuses, NewRoundAlert, nextRoundStatuses, roundEffects, type RoundSubject } from "@/components/pokemon-sheet/status";
import { PokemonSheet } from "@/components/pokemon-sheet/PokemonSheet";
import { useCampaignFilter } from "@/hooks/use-campaign-filter";
import { useDex } from "@/hooks/use-dex";
import { useToast } from "@/hooks/use-toast";
import { getTotalStat } from "@/lib/stats";
import { formatEnumName } from "@/lib/utils";
import { type AllyEntry, EncounterContext, isShiny } from "./encounter-context";

const clampHp = (pokemon: T.Pokemon): T.Pokemon => {
  const maxHp = pokemon.pokemonTemplate.baseHp + getTotalStat(pokemon, "vitality");
  return { ...pokemon, currentHp: Math.max(0, Math.min(maxHp, pokemon.currentHp)) };
};


const TabLabel = ({ index, name, image, shiny, turn }: { index: number; name: string; image: string; shiny?: boolean; turn: number }) => (
  <span className="flex items-center justify-center gap-2">
    <Sprite image={image} set="box" shiny={shiny} className="size-7" />
    <span className="max-w-40 truncate">
      {index + 1}. {name}
    </span>
    {shiny && <ShinyMark compact />}
    <span className="font-normal whitespace-nowrap text-label-2 tabular-nums">· Turn {turn}</span>
  </span>
);

const AddAllyPanel = ({ onAdded }: { onAdded: (key: string) => void }) => {
  const { allies, setAllies, settings } = React.useContext(EncounterContext);
  const { state: campaignFilter } = useCampaignFilter();
  const { toast } = useToast();
  const { data: owned, isFetching: ownedLoading } = usePokemonControllerFindAllMinimal({});
  const { data: dex, isFetching: dexLoading } = useDex();
  const [pending, setPending] = React.useState(false);
  const ownedItems = React.useMemo(
    () =>
      [...(owned ?? [])]
        .sort((first, second) => (first.name ?? "").localeCompare(second.name ?? ""))
        .map((pokemon) => ({
          value: pokemon.id,
          label: pokemon.name,
          detail: [formatEnumName(pokemon.rank), ...pokemon.types.map(formatEnumName)].join(" · "),
        })),
    [owned],
  );
  const speciesItems = React.useMemo(
    () =>
      (dex ?? []).map((species) => ({
        value: species.id,
        label: species.name,
        detail: `#${species.dexID || species.number} · ${formatEnumName(species.recommendedRank)}`,
      })),
    [dex],
  );
  const addOwned = (id: string) => {
    const pokemon = owned?.find((other) => other.id === id);
    if (!pokemon) return;
    const key = `ally-${pokemon.id}`;
    if (!allies.some((ally) => ally.key === key))
      setAllies((allies) => [...allies, { key, kind: "owned", pokemonId: pokemon.id, name: pokemon.name, image: pokemon.image, shiny: pokemon.shiny }]);
    onAdded(key);
  };
  const addSpecies = async (id: string) => {
    const species = dex?.find((other) => other.id === id);
    if (!species) return;
    setPending(true);
    try {
      const [pokemon] = await apiFetch<T.Pokemon[]>({
        url: "/pokemon/generate",
        method: "post",
        body: {
          pokemonTemplateId: species.id,
          rank: species.recommendedRank === Rank.UNRANKED ? Rank.STARTER : species.recommendedRank,
          numberToGenerate: 1,
          seed: Date.now(),
          rankUpMethod: settings.rankUpMethod,
          campaignIds: campaignFilter.campaignIds,
          includeCore: campaignFilter.includeCore,
        } satisfies T.GeneratePokemonBody,
      });
      if (!pokemon) throw new Error("No Pokémon generated");
      const key = `ally-${pokemon.id}`;
      setAllies((allies) => [...allies, { key, kind: "species", pokemon }]);
      onAdded(key);
    } catch {
      toast({ title: `Couldn’t add ${species.name}`, description: "Please try again." });
    } finally {
      setPending(false);
    }
  };
  return (
    <fieldset disabled={pending} aria-busy={pending} className="grid min-w-0 gap-2 sm:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-footnote text-label-2">From My Pokémon</span>
        <Picker
          label="Add from My Pokémon"
          items={ownedItems}
          value=""
          onChange={addOwned}
          placeholder={owned?.length === 0 ? "No Pokémon yet" : "Choose one of your Pokémon"}
          loading={ownedLoading}
          clearable={false}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-footnote text-label-2">Any Pokémon by name</span>
        <Picker
          label="Add any Pokémon"
          items={speciesItems}
          value=""
          onChange={addSpecies}
          placeholder={pending ? "Adding…" : "Search a species"}
          loading={dexLoading}
          clearable={false}
        />
      </div>
    </fieldset>
  );
};

export const EncounterDetails = ({
  selectedId,
  onSelect,
  showTyping,
}: {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  showTyping: boolean;
}) => {
  const { entries, setEntries, isGenerating, allies, setAllies, turns, setTurns, boosts, setBoosts, usedMoves, setUsedMoves, statuses, setStatuses } =
    React.useContext(EncounterContext);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [confirmingRound, setConfirmingRound] = React.useState(false);
  const idPrefix = React.useId();
  const [adding, setAdding] = React.useState(false);
  // Phones start with only the tabs showing to leave room for the sheet.
  const [showControls, setShowControls] = React.useState(() => !window.matchMedia("(max-width: 1023px)").matches);
  const selectedEnemy = entries.find((entry) => entry.pokemon.id === selectedId);
  const selectedAlly = allies.find((ally) => ally.key === selectedId);
  const revealSelectedTab = React.useCallback(
    (element: HTMLDivElement | null) => {
      element?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    [selectedId],
  );
  const updatePokemon = (changes: Partial<T.Pokemon>) => {
    setEntries((entries) =>
      entries.map((entry) => (entry.pokemon.id === selectedId ? { ...entry, pokemon: clampHp({ ...entry.pokemon, ...changes }) } : entry)),
    );
  };
  const updateAlly = (changes: Partial<T.Pokemon>) => {
    setAllies((allies) =>
      allies.map((ally) => (ally.key === selectedId && ally.kind === "species" ? { ...ally, pokemon: clampHp({ ...ally.pokemon, ...changes }) } : ally)),
    );
  };
  const removeAlly = (key: string) => {
    const index = allies.findIndex((ally) => ally.key === key);
    const rest = allies.filter((ally) => ally.key !== key);
    setAllies(rest);
    setTurns(({ [key]: _removed, ...turns }) => turns);
    setBoosts(({ [key]: _removed, ...boosts }) => boosts);
    setUsedMoves(({ [key]: _removed, ...usedMoves }) => usedMoves);
    setStatuses(({ [key]: _removed, ...statuses }) => statuses);
    onSelect(rest[Math.min(index, rest.length - 1)]?.key ?? entries[0]?.pokemon.id ?? null);
  };
  const turnOf = (key: string) => turns[key] ?? 1;
  const fightOf = (key: string): SheetFight => ({
    turn: turnOf(key),
    setTurn: (value) => setTurns((turns) => ({ ...turns, [key]: value })),
    boosts: boosts[key] ?? {},
    setBoosts: (value) => setBoosts((boosts) => ({ ...boosts, [key]: value })),
    usedMoves: usedMoves[key] ?? [],
    setUsedMoves: (ids) => setUsedMoves((usedMoves) => ({ ...usedMoves, [key]: ids })),
    statuses: statuses[key] ?? {},
    setStatuses: (value) => setStatuses((statuses) => ({ ...statuses, [key]: value })),
  });
  const allyName = (ally: AllyEntry) => (ally.kind === "owned" ? ally.name : ally.pokemon.pokemonTemplate.name);
  const roundSubjects: RoundSubject[] = [
    ...allies.map((ally) => ({
      key: ally.key,
      name: allyName(ally),
      hp: ally.kind === "species" ? ally.pokemon.currentHp : queryClient.getQueryData<T.Pokemon>(["pokemon", ally.pokemonId])?.currentHp,
      statuses: statuses[ally.key] ?? {},
    })),
    ...entries.map((entry) => ({
      key: entry.pokemon.id,
      name: entry.pokemon.pokemonTemplate.name,
      hp: entry.pokemon.currentHp,
      statuses: statuses[entry.pokemon.id] ?? {},
    })),
  ].filter((subject) => hasStatuses(subject.statuses));
  const roundStarted =
    roundSubjects.length > 0 || Object.values(turns).some((turn) => turn !== 1) || Object.values(usedMoves).some((ids) => ids.length > 0);
  const damageOf = (key: string) => roundEffects(statuses[key]).reduce((sum, effect) => sum + effect.damage, 0);
  const hurt = (pokemon: T.Pokemon, damage: number) => (damage > 0 ? { ...pokemon, currentHp: Math.max(0, pokemon.currentHp - damage) } : pokemon);
  /** Saved Pokémon take their damage on the server; an open sheet picks it up when the query refreshes. */
  const hurtOwned = async (pokemonId: string, damage: number) => {
    try {
      const pokemon = await apiFetch<T.Pokemon>({ url: "/pokemon/{id}", method: "get", pathParams: { id: pokemonId } });
      await apiFetch<T.Pokemon>({
        url: "/pokemon",
        method: "patch",
        body: { id: pokemonId, currentHp: Math.max(0, pokemon.currentHp - damage) } satisfies T.UpdatePokemonBody,
      });
      await queryClient.invalidateQueries({ queryKey: ["pokemon", pokemonId] });
    } catch {
      toast({ title: "Couldn’t update HP", description: "Check your connection and try again." });
    }
  };
  const refreshRound = () => {
    setEntries((entries) => entries.map((entry) => ({ ...entry, pokemon: hurt(entry.pokemon, damageOf(entry.pokemon.id)) })));
    setAllies((allies) => allies.map((ally) => (ally.kind === "species" ? { ...ally, pokemon: hurt(ally.pokemon, damageOf(ally.key)) } : ally)));
    for (const ally of allies) if (ally.kind === "owned" && damageOf(ally.key) > 0) void hurtOwned(ally.pokemonId, damageOf(ally.key));
    setStatuses((statuses) => Object.fromEntries(Object.entries(statuses).map(([key, value]) => [key, nextRoundStatuses(value)])));
    setTurns({});
    setUsedMoves({});
  };
  return (
    <Sheet
      open={selectedEnemy !== undefined || selectedAlly !== undefined}
      onOpenChange={(open) => {
        if (open) return;
        onSelect(null);
        setAdding(false);
      }}
      title="Encounter details"
      description="Switch Pokémon using the tabs. Tap a move to roll accuracy or damage. Track each Pokémon's turn (the Nth action in a round needs N successes), check moves as they're used, adjust temporary stats and set statuses. Refresh round applies statuses and resets turns and used moves."
      descriptionAtEnd
      initialExpanded
      className="lg:max-w-5xl"
    >
      {(selectedEnemy || selectedAlly) && (
        <>
          <div ref={revealSelectedTab} className="sticky top-0 z-20 flex flex-col gap-2 border-b border-hairline bg-canvas p-3">
            {showControls && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3>
                    <button
                      type="button"
                      aria-expanded
                      onClick={() => {
                        setShowControls(false);
                        setAdding(false);
                      }}
                      className="flex items-center gap-1 text-footnote font-semibold text-label-2 uppercase hover:text-tint"
                    >
                      Your Pokémon
                      <ChevronUp aria-hidden className="size-3.5" />
                      <span className="sr-only">(hide controls)</span>
                    </button>
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      aria-expanded={adding}
                      onClick={() => setAdding(!adding)}
                      className={button({ variant: adding ? "tinted" : "gray", size: "sm" })}
                    >
                      <Plus aria-hidden className="size-3.5" strokeWidth={2.5} />
                      Add Pokémon
                    </button>
                    <button
                      type="button"
                      disabled={!roundStarted}
                      onClick={() => (roundSubjects.length > 0 ? setConfirmingRound(true) : refreshRound())}
                      className={button({ variant: "gray", size: "sm" })}
                    >
                      <RotateCcw aria-hidden className="size-3.5" />
                      Refresh round
                    </button>
                  </div>
                </div>
                {adding && (
                  <AddAllyPanel
                    onAdded={(key) => {
                      onSelect(key);
                      setAdding(false);
                    }}
                  />
                )}
              </>
            )}
            <NewRoundAlert open={confirmingRound} onOpenChange={setConfirmingRound} subjects={roundSubjects} onConfirm={refreshRound} />
            <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
            {allies.length > 0 ? (
              <div className="overflow-x-auto">
                <Segmented
                  label="Your Pokémon"
                  idPrefix={idPrefix}
                  value={selectedAlly?.key ?? ""}
                  onChange={onSelect}
                  options={allies.map((ally, index) => ({
                    value: ally.key,
                    label:
                      ally.kind === "owned" ? (
                        <TabLabel index={index} name={ally.name} image={ally.image} shiny={ally.shiny} turn={turnOf(ally.key)} />
                      ) : (
                        <TabLabel
                          index={index}
                          name={ally.pokemon.pokemonTemplate.name}
                          image={ally.pokemon.pokemonTemplate.image}
                          turn={turnOf(ally.key)}
                        />
                      ),
                    trailing:
                      ally.key === selectedAlly?.key ? (
                        <button
                          type="button"
                          aria-label={`Remove ${allyName(ally)} from the encounter`}
                          title="Remove from encounter"
                          onClick={() => removeAlly(ally.key)}
                          className="mr-1 grid size-9 shrink-0 place-items-center rounded-full text-label-2 transition-colors hover:bg-fill hover:text-tint lg:size-6"
                        >
                          <X aria-hidden className="size-4 lg:size-3.5" />
                        </button>
                      ) : undefined,
                  }))}
                  className="w-max min-w-full"
                />
              </div>
            ) : (
              showControls &&
              !adding && <p className="text-footnote text-label-2">Add your Pokémon, or any species, to track them alongside the encounter.</p>
            )}
            {showControls && <h3 className="mt-1 text-footnote font-semibold text-label-2 uppercase">Encounter Pokémon</h3>}
            {entries.length > 0 ? (
              <div className="overflow-x-auto">
                <Segmented
                  label="Encounter Pokémon"
                  idPrefix={idPrefix}
                  value={selectedEnemy?.pokemon.id ?? ""}
                  onChange={onSelect}
                  options={entries.map((entry, index) => ({
                    value: entry.pokemon.id,
                    label: (
                      <TabLabel
                        index={index}
                        name={entry.pokemon.pokemonTemplate.name}
                        image={entry.pokemon.pokemonTemplate.image}
                        shiny={isShiny(entry)}
                        turn={turnOf(entry.pokemon.id)}
                      />
                    ),
                  }))}
                  className="w-max min-w-full"
                />
              </div>
            ) : (
              <p className="text-footnote text-label-2">No encounter Pokémon.</p>
            )}
            </div>
            {!showControls && (
              <button
                type="button"
                aria-expanded={false}
                aria-label="Show encounter controls"
                title="Add Pokémon, refresh round"
                onClick={() => setShowControls(true)}
                className={button({ variant: "gray", size: "icon", className: "size-9 shrink-0 lg:size-7" })}
              >
                <ChevronDown aria-hidden className="size-4" />
              </button>
            )}
            </div>
          </div>
          {selectedEnemy && (
            <div key={selectedEnemy.pokemon.id} {...segmentPanelProps(idPrefix, selectedEnemy.pokemon.id)}>
              <StaticPokemonProvider
                pokemon={{ ...selectedEnemy.pokemon, shiny: isShiny(selectedEnemy) }}
                onChange={isGenerating ? undefined : updatePokemon}
              >
                <PokemonSheet
                  showButtons="add"
                  showTyping={showTyping}
                  embedded
                  showHeader={false}
                  fight={fightOf(selectedEnemy.pokemon.id)}
                />
              </StaticPokemonProvider>
            </div>
          )}
          {selectedAlly && (
            <div key={selectedAlly.key} {...segmentPanelProps(idPrefix, selectedAlly.key)}>
              {selectedAlly.kind === "owned" ? (
                <PokemonProvider id={selectedAlly.pokemonId}>
                  <PokemonSheet embedded showHeader={false} showActions={false} fight={fightOf(selectedAlly.key)} />
                </PokemonProvider>
              ) : (
                <StaticPokemonProvider pokemon={selectedAlly.pokemon} onChange={updateAlly}>
                  <PokemonSheet showButtons="add" embedded showHeader={false} showActions={false} fight={fightOf(selectedAlly.key)} />
                </StaticPokemonProvider>
              )}
            </div>
          )}
        </>
      )}
    </Sheet>
  );
};
