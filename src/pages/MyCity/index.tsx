import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, Building2, Compass, Info, MoreHorizontal, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import * as React from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CITY_SKILLS, CRAFTING_SKILLS, POKEMON_TYPES, RANKS, SUPPORT_SKILLS, type Campaign, type City, type CityAssignment, type CityBody, type CitySkill, type NamedEntry, type Pokemon, type ProfileSkill, type Rank, type Trainer, type UpdatePokemonBody } from "../../../shared/types";
import { cityLimits, cityRankGroups, cityValues, effectiveProfile, skillGrant, type ResidentWork } from "../../../shared/cities";
import { canWork } from "../../../shared/crafting";
import { apiFetch, type ApiFetchError } from "@/api/client";
import { button } from "@/components/kit/button";
import { Group, Row } from "@/components/kit/List";
import { PageHeader } from "@/components/kit/PageHeader";
import { Picker } from "@/components/kit/Picker";
import { RankBall, TypePill, TypeIcon, typeColor } from "@/components/kit/Pills";
import { Sheet } from "@/components/kit/Sheet";
import { Sprite } from "@/components/kit/Sprite";
import { ShinyMark, shinyRing } from "@/components/kit/Shiny";
import { DeleteAlert, MenuItem } from "@/components/pokemon-sheet/actions";
import { PokemonProvider } from "@/components/pokemon-sheet/context";
import { PokemonSheet } from "@/components/pokemon-sheet/PokemonSheet";
import { useToast } from "@/hooks/use-toast";
import { useFriends } from "@/hooks/use-friends";
import { useMe } from "@/layout/AppShell";
import { cn, formatEnumName } from "@/lib/utils";
import { CityCrafting } from "./Crafting";
import { CityOverrides } from "./Overrides";
import { SkillHelpSheet } from "./SkillHelp";
import { SkillIcon, errorText, field, panel, skillLabel } from "./common";

/** What cityValues needs per resident: the city's bonus, profile and grant override, and the species' types. */
const residentWork = (city: City, residents: Pokemon[]): Record<string, ResidentWork> =>
  Object.fromEntries(residents.map(resident => [resident.id, {
    bonus: city.bonuses[resident.id] ?? 0, profile: city.profiles[resident.id] ?? {}, types: resident.pokemonTemplate.types, grants: city.grants?.[resident.pokemonTemplateId],
  }]));
type Change =
  | { kind: "create"; name: string; campaignId?: string }
  | { kind: "settings"; id: string; body: CityBody }
  | { kind: "delete"; id: string }
  | { kind: "invite"; id: string; email: string }
  | { kind: "remove"; id: string; email: string }
  | { kind: "assign"; body: UpdatePokemonBody }
  | { kind: "add"; cityId: string; pokemonTemplateId: string; rank: Rank };

function useCityChange() {
  const client = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: (change: Change): Promise<{ id: string }> => {
      switch (change.kind) {
        case "create": return apiFetch<City>({ url: "/cities", method: "post", body: { name: change.name, campaignId: change.campaignId } satisfies CityBody });
        case "settings": return apiFetch<City>({ url: `/cities/${encodeURIComponent(change.id)}`, method: "patch", body: change.body });
        case "delete": return apiFetch<{ id: string; left?: boolean }>({ url: `/cities/${encodeURIComponent(change.id)}`, method: "delete" });
        case "invite": return apiFetch<City>({ url: `/cities/${encodeURIComponent(change.id)}/members`, method: "post", body: { email: change.email } });
        case "remove": return apiFetch<City>({ url: `/cities/${encodeURIComponent(change.id)}/members/${encodeURIComponent(change.email)}`, method: "delete" });
        case "assign": return apiFetch<Pokemon>({ url: "/pokemon", method: "patch", body: change.body });
        case "add": return apiFetch<Pokemon>({ url: "/pokemon", method: "post", body: { cityId: change.cityId, pokemonTemplateId: change.pokemonTemplateId, rank: change.rank } });
      }
    },
    onSuccess: async () => {
      await Promise.all(["cities", "pokemon", "trainers"].map(key => client.invalidateQueries({ queryKey: [key], refetchType: "all" })));
      toast({ title: "City changes saved" });
    },
    onError: (error: ApiFetchError) => toast({ title: "City changes could not be saved", description: errorText(error) }),
  });
}

/** Moves one resident to a skill, an action or back to unassigned, updating the page before the server answers. */
function useCityWork(city: City, residents: Pokemon[]) {
  const client = useQueryClient();
  const { toast } = useToast();
  return useMutation({
    mutationFn: ({ pokemonId, target }: { pokemonId: string; target: CityAssignment | null }) =>
      apiFetch<City>({ url: `/cities/${encodeURIComponent(city.id)}`, method: "patch", body: { assignments: { [pokemonId]: target } } satisfies CityBody }),
    onMutate: async ({ pokemonId, target }) => {
      await client.cancelQueries({ queryKey: ["cities"] });
      const previous = client.getQueryData<City[]>(["cities"]);
      client.setQueryData<City[]>(["cities"], cities => cities?.map(entry => {
        if (entry.id !== city.id) return entry;
        const { [pokemonId]: _old, ...assignments } = entry.assignments;
        if (target) assignments[pokemonId] = target;
        return { ...entry, assignments, ...cityValues(entry.rank, entry.tags, assignments, residentWork(entry, residents)) };
      }));
      return { previous };
    },
    onError: (error: ApiFetchError, _change, context) => {
      if (context?.previous) client.setQueryData(["cities"], context.previous);
      toast({ title: "The assignment could not be saved", description: errorText(error) });
    },
    onSettled: () => client.invalidateQueries({ queryKey: ["cities"] }),
  });
}

/** Where a city's page lives: My City, or the Cities tab of its campaign. Called without an ID for the list. */
const CityPathContext = React.createContext<(id?: string) => string>(id => id ? `/myCity/${encodeURIComponent(id)}` : "/myCity");

/** Creates a city; with `campaignId` it belongs to that campaign and can craft its entries. */
export const CreateCity = ({ campaignId }: { campaignId?: string }) => {
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const change = useCityChange();
  const navigate = useNavigate();
  const cityPath = React.useContext(CityPathContext);
  return <>
    <button type="button" onClick={() => setOpen(true)} className={button({ variant: "tinted" })}><Plus aria-hidden className="size-4" />New city</button>
    <Sheet open={open} onOpenChange={setOpen} title="New city" initialExpanded>
      <form className="space-y-4 p-4" onSubmit={event => {
        event.preventDefault();
        change.mutate({ kind: "create", name: name.trim(), campaignId }, { onSuccess: result => {
          setOpen(false);
          setName("");
          navigate(cityPath(result.id));
        } });
      }}>
        <label className="flex flex-col gap-2">City name<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} className={field} /></label>
        {campaignId && <p className="text-footnote text-label-2">The city can research and craft this campaign's Pokémon, moves, abilities and items, as well as core items.</p>}
        <button disabled={!name.trim() || change.isPending} className={button({ variant: "filled" })}>Create city</button>
      </form>
    </Sheet>
  </>;
};

const AddPokemon = ({ city, pokemon, cities }: { city: City; pokemon: Pokemon[]; cities: City[] }) => {
  const [open, setOpen] = React.useState(false);
  const [source, setSource] = React.useState<"existing" | "new">("existing");
  const [selected, setSelected] = React.useState("");
  const [species, setSpecies] = React.useState("");
  const [rank, setRank] = React.useState<Rank>("UNRANKED");
  const change = useCityChange();
  const campaigns = useQuery({
    queryKey: ["campaigns"],
    queryFn: ({ signal }) => apiFetch<Campaign[]>({ url: "/campaigns", method: "get", signal }),
    enabled: open,
  });
  const campaignIds = campaigns.data?.map(campaign => campaign.id);
  const templates = useQuery({
    queryKey: ["pokemon-templates", "names", campaignIds],
    queryFn: ({ signal }) => apiFetch<NamedEntry[]>({ url: "/pokemon-templates/names", method: "post", body: { includeCore: true, campaignIds }, signal }),
    enabled: open && !!campaignIds,
  });
  const candidates = pokemon.filter(entry => entry.cityId !== city.id);
  const failed = campaigns.isError || templates.isError;
  const full = pokemon.filter(entry => entry.cityId === city.id).length >= city.limits.residents;
  return <>
    <button type="button" onClick={() => setOpen(true)} disabled={full} title={full ? `${city.name} is full for its rank` : undefined} className={button({ variant: "filled" })}><Plus aria-hidden className="size-4" />Add Pokémon</button>
    <Sheet open={open} onOpenChange={setOpen} title={`Add to ${city.name}`} initialExpanded>
      <form className="space-y-4 p-4" onSubmit={event => {
        event.preventDefault();
        change.mutate(source === "new"
          ? { kind: "add", cityId: city.id, pokemonTemplateId: species, rank }
          : { kind: "assign", body: { id: selected, cityId: city.id } }, {
          onSuccess: () => { setOpen(false); setSelected(""); setSpecies(""); },
        });
      }}>
        <label className="flex flex-col gap-2">Source
          <select className={field} value={source} onChange={event => setSource(event.target.value === "new" ? "new" : "existing")}>
            <option value="existing">My Pokémon / trainers / cities</option><option value="new">New Pokémon from the Pokédex</option>
          </select>
        </label>
        {source === "existing" ? <>
          <Picker label="Pokémon" value={selected} onChange={setSelected} items={candidates.map(entry => ({
            value: entry.id, label: `${entry.nickname || entry.pokemonTemplate.name} - ${formatEnumName(entry.rank)}`,
            detail: entry.trainer?.name ? `Trainer: ${entry.trainer.name}` : entry.cityId ? `City: ${cities.find(city => city.id === entry.cityId)?.name ?? entry.cityId}` : "Unassigned",
          }))} />
          <p className="text-footnote text-label-2">Moves the original sheet here, removing its previous trainer or city assignment. No copy is made.</p>
          {!candidates.length && <p>No Pokémon available. Choose a new Pokémon from the Pokédex instead.</p>}
        </> : <>
          {failed ? <div role="alert"><p>The Pokédex could not be loaded.</p><button type="button" className={button({ variant: "tinted" })} onClick={() => { campaigns.refetch(); templates.refetch(); }}>Try again</button></div> :
            <Picker label="Species" value={species} onChange={setSpecies} loading={!templates.data} items={(templates.data ?? []).map(entry => ({ value: entry.id, label: entry.name, detail: entry.campaignName ?? "Core" }))} />}
          <label className="flex flex-col gap-2">Rank<select className={field} value={rank} onChange={event => setRank(event.target.value as Rank)}>
            {RANKS.map(rank => <option key={rank} value={rank}>{formatEnumName(rank)}</option>)}
          </select></label>
          <p className="text-footnote text-label-2">Creates a city resident, not a personal Pokémon. Edit its stats and moves from the city roster.</p>
        </>}
        <button disabled={change.isPending || (source === "new" ? !species || failed : !selected)} className={button({ variant: "filled" })}>Add to city</button>
      </form>
    </Sheet>
  </>;
};

/** The Overview's title: the city's name, which members can rename, and its rank, which they can change in place. */
const CityHeading = ({ city, residentCount }: { city: City; residentCount: number }) => {
  const [editing, setEditing] = React.useState(false);
  const [name, setName] = React.useState(city.name);
  const change = useCityChange();
  return <div className="flex flex-col gap-2">
    {editing ? <form className="flex flex-wrap items-center gap-2" onSubmit={event => {
      event.preventDefault();
      change.mutate({ kind: "settings", id: city.id, body: { name: name.trim() } }, { onSuccess: () => setEditing(false) });
    }}>
      <input required autoFocus maxLength={100} aria-label="City name" className={cn(field, "min-w-0 flex-1")} value={name} onChange={event => setName(event.target.value)} />
      <div className="flex gap-2">
        <button disabled={change.isPending || !name.trim()} className={button({ variant: "filled", size: "sm" })}>Save</button>
        <button type="button" className={button({ variant: "plain", size: "sm" })} onClick={() => { setName(city.name); setEditing(false); }}>Cancel</button>
      </div>
    </form> : <div className="flex min-w-0 items-center gap-1">
      <h2 className="min-w-0 truncate text-title-3 font-semibold">{city.name}</h2>
      <button type="button" aria-label={`Rename ${city.name}`} className={cn(button({ variant: "plain", size: "sm" }), "shrink-0")}
        onClick={() => { setName(city.name); setEditing(true); }}><Pencil aria-hidden className="size-4" /></button>
    </div>}
    <label className="flex flex-wrap items-center gap-2 text-subhead">
      <RankBall rank={city.rank} className="size-5" />
      <span className="sr-only">City rank</span>
      <select className={cn(field, "w-auto py-1.5")} value={city.rank} disabled={change.isPending}
        onChange={event => change.mutate({ kind: "settings", id: city.id, body: { rank: event.target.value as Rank } })}>
        {RANKS.map(option => <option key={option} value={option} disabled={cityLimits(option).residents < residentCount}>
          {formatEnumName(option)}{cityLimits(option).residents < residentCount ? " (too small)" : ""}
        </option>)}
      </select>
      <span className="text-footnote text-label-2">Up to {city.limits.residents} residents · skills up to {city.limits.skill}</span>
    </label>
  </div>;
};

const CitySettings = ({ city, residentCount }: { city: City; residentCount: number }) => {
  const [tags, setTags] = React.useState(city.tags);
  const [tag, setTag] = React.useState("");
  const change = useCityChange();
  const navigate = useNavigate();
  const cityPath = React.useContext(CityPathContext);
  return <div className="space-y-5">
    <form className={`${panel} space-y-5`} onSubmit={event => {
      event.preventDefault();
      change.mutate({ kind: "settings", id: city.id, body: { tags } });
    }}>
      <div className="space-y-3">
        <h2 className="text-title-3 font-semibold">Custom actions</h2>
        <p className="text-footnote text-label-2">Describe capabilities such as Can heal or Can produce food, then assign residents to them like skills. Removing an action unassigns its residents.</p>
        <div className="space-y-2">{tags.map(value => <div key={value} className="flex items-center gap-2">
          <span className="flex-1">{value}</span>
          <button type="button" aria-label={`Remove action ${value}`} className={button({ variant: "tinted", size: "sm" })} onClick={() => setTags(tags.filter(tag => tag !== value))}>Remove ×</button>
        </div>)}</div>
        <div className="flex gap-2">
          <input aria-label="New action" maxLength={80} className={field} value={tag} onChange={event => setTag(event.target.value)} placeholder="Can heal" />
          <button type="button" disabled={!tag.trim() || tags.length >= 50} className={button({ variant: "gray" })} onClick={() => { setTags([...new Set([...tags, tag.trim()])]); setTag(""); }}>Add action</button>
        </div>
      </div>
      <button disabled={change.isPending} className={button({ variant: "filled" })}>Save actions</button>
    </form>
    <div className={panel}>
      {city.members.length > 1 ? <>
        <p className="mb-3 text-subhead text-label-2">The other members keep this city and its residents. You can come back only if one of them invites you again.</p>
        <button type="button" disabled={change.isPending} className={button({ variant: "gray" })} onClick={() => {
          if (window.confirm(`Leave ${city.name}?`)) change.mutate({ kind: "delete", id: city.id }, { onSuccess: () => navigate(cityPath()) });
        }}>Leave city</button>
      </> : <>
        <p className="mb-3 text-subhead text-label-2">Before deleting this city, move or delete every resident in the Pokémon roster.</p>
        <button type="button" disabled={change.isPending || residentCount > 0} className={button({ variant: "gray" })} onClick={() => {
          if (window.confirm(`Delete ${city.name}?`)) change.mutate({ kind: "delete", id: city.id }, { onSuccess: () => navigate(cityPath()) });
        }}>Delete city</button>
      </>}
    </div>
  </div>;
};

const CityMembers = ({ city }: { city: City }) => {
  const [email, setEmail] = React.useState("");
  const change = useCityChange();
  const me = useMe().data?.email;
  const suggestions = useFriends().data?.friends.filter(friend => !city.members.includes(friend.email)) ?? [];
  const leader = city.members[0];
  return <section className={`${panel} space-y-4`}>
    <h2 className="text-title-3 font-semibold">Members</h2>
    <p className="text-subhead text-label-2">Everyone in the city can see, add and take its residents and edit its skills. Add one of your friends, or invite anyone with the email they log in with. The leader can delete residents and remove members; a removed member's residents stay in the city.</p>
    <ul className="divide-y divide-hairline">
      {city.members.map(member => <li key={member} className="flex items-center gap-2 py-2">
        <span className="flex-1 break-all">{member}{member === leader && <span className="text-label-2"> (leader)</span>}{member === me && <span className="text-label-2"> (you)</span>}</span>
        {leader === me && member !== me && <button type="button" disabled={change.isPending} className={button({ variant: "tinted", size: "sm" })} onClick={() => {
          if (window.confirm(`Remove ${member} from ${city.name}?`)) change.mutate({ kind: "remove", id: city.id, email: member });
        }}>Remove</button>}
      </li>)}
    </ul>
    {suggestions.length > 0 && <div className="space-y-1">
      <h3 className="text-footnote font-semibold uppercase tracking-wide text-label-2">Add a friend</h3>
      <ul className="divide-y divide-hairline">
        {suggestions.map(friend => <li key={friend.email} className="flex items-center gap-2 py-2">
          <span className="min-w-0 flex-1">
            <span className="block break-all">{friend.email}</span>
            <span className="block text-subhead text-label-2">{friend.trainers.length ? friend.trainers.map(trainer => trainer.name || "Unnamed trainer").join(", ") : "No trainers yet"}</span>
          </span>
          <button type="button" disabled={change.isPending} className={button({ variant: "tinted", size: "sm" })}
            onClick={() => change.mutate({ kind: "invite", id: city.id, email: friend.email })}>Add</button>
        </li>)}
      </ul>
    </div>}
    <form className="flex gap-2" onSubmit={event => {
      event.preventDefault();
      change.mutate({ kind: "invite", id: city.id, email: email.trim() }, { onSuccess: () => setEmail("") });
    }}>
      <input type="email" required maxLength={254} aria-label="Friend's email" placeholder="friend@example.com" className={field} value={email} onChange={event => setEmail(event.target.value)} />
      <button disabled={!email.trim() || change.isPending} className={button({ variant: "tinted" })}>Invite</button>
    </form>
  </section>;
};

/** Moves the original sheet out of the city; a full city is listed but cannot be picked. */
const MoveResident = ({ pokemon, cities, trainers, allPokemon, open, onOpenChange }: {
  pokemon: Pokemon; cities: City[]; trainers: Trainer[]; allPokemon: Pokemon[]; open: boolean; onOpenChange: (open: boolean) => void;
}) => {
  const change = useCityChange();
  const move = (destination: Omit<UpdatePokemonBody, "id">) => {
    if (!change.isPending) change.mutate({ kind: "assign", body: { id: pokemon.id, ...destination } }, { onSuccess: () => onOpenChange(false) });
  };
  const otherCities = cities.filter(city => city.id !== pokemon.cityId);
  return <Sheet open={open} onOpenChange={onOpenChange} title={`Move ${pokemon.nickname || pokemon.pokemonTemplate.name}`} description="Its sheet keeps its stats and moves." initialExpanded>
    <div className="flex flex-col gap-6 p-4">
      <Group><Row title="My Pokémon" subtitle="Assign to me" onClick={() => move({ takeOwnership: true })} /></Group>
      {trainers.length > 0 && <Group title="Trainers">
        {trainers.map(trainer => <Row key={trainer.id} title={trainer.name || "Unnamed trainer"} onClick={() => move({ trainerId: trainer.id })} />)}
      </Group>}
      {otherCities.length > 0 && <Group title="Cities">
        {otherCities.map(city => {
          const full = allPokemon.filter(entry => entry.cityId === city.id).length >= city.limits.residents;
          return <Row key={city.id} title={city.name} value={full ? "Full" : undefined} onClick={full ? undefined : () => move({ cityId: city.id })} />;
        })}
      </Group>}
    </div>
  </Sheet>;
};

const ResidentCard = ({ pokemon, cityId, canDelete, cities, trainers, allPokemon }: { pokemon: Pokemon; cityId: string; canDelete: boolean; cities: City[]; trainers: Trainer[]; allPokemon: Pokemon[] }) => {
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [moving, setMoving] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const name = pokemon.nickname || pokemon.pokemonTemplate.name;
  return <li className={cn("relative min-w-0 rounded-xl bg-fill transition-colors duration-150 hover:bg-fill-strong", pokemon.shiny && shinyRing)}>
    <Link to={`/myCity/${cityId}/pokemon/${pokemon.id}`} className="flex flex-col items-center gap-1 rounded-xl p-2 text-center outline-none focus-visible:outline-2 focus-visible:outline-focus sm:flex-row sm:gap-3 sm:text-left">
      <Sprite image={pokemon.pokemonTemplate.image} set="box" shiny={pokemon.shiny} className="h-14 w-17 shrink-0" />
      <span className="max-w-full min-w-0 flex-1">
        <span className="flex items-center justify-center gap-1.5 font-semibold sm:justify-start sm:pr-7"><span className="truncate">{name}</span>{pokemon.shiny && <ShinyMark compact />}</span>
        <span className="flex items-center justify-center gap-1.5 text-footnote text-label-2 sm:justify-start"><RankBall rank={pokemon.rank} className="size-3.5" />{formatEnumName(pokemon.rank)}</span>
        <span className="mt-1 flex flex-wrap justify-center gap-1 sm:justify-start">{pokemon.pokemonTemplate.types.map(type => <TypePill key={type} type={type} size="sm" />)}</span>
      </span>
    </Link>
    <PopoverPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
      <PopoverPrimitive.Trigger aria-label={`More actions for ${name}`} className="absolute top-1 right-1 grid size-9 place-items-center rounded-full text-label-2 outline-none hover:bg-fill-strong focus-visible:outline-2 focus-visible:outline-focus lg:size-7">
        <MoreHorizontal aria-hidden className="size-4" />
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content align="end" sideOffset={6} className="z-50 w-52 overflow-hidden rounded-xl border border-hairline bg-surface/95 shadow-float backdrop-blur-xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 [--tw-duration:150ms]">
          <MenuItem icon={<ArrowRightLeft />} onClick={() => { setMenuOpen(false); setMoving(true); }}>Move…</MenuItem>
          {canDelete && <MenuItem icon={<Trash2 />} destructive onClick={() => { setMenuOpen(false); setDeleting(true); }}>Delete Pokémon</MenuItem>}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
    <MoveResident pokemon={pokemon} cities={cities} trainers={trainers} allPokemon={allPokemon} open={moving} onOpenChange={setMoving} />
    {canDelete && <DeleteAlert pokemon={pokemon} open={deleting} onOpenChange={setDeleting} onDeleted={() => client.invalidateQueries({ queryKey: ["cities"] })} />}
  </li>;
};

type WorkTarget = CityAssignment | "unassigned";
const targetLabel = (target: WorkTarget) =>
  target === "unassigned" ? "Unassigned" : target.startsWith("skill:") ? skillLabel(target.slice(6) as CitySkill) : target.slice(4);

/** Drag residents (or tap one, then a skill) to choose the skill or action each one works on. */
const CityWorkBoard = ({ city, residents }: { city: City; residents: Pokemon[] }) => {
  const work = useCityWork(city, residents);
  const [selected, setSelected] = React.useState<string | null>(null);
  // `from` is the skill open before, so switching can slide in from that side.
  const [opened, setOpened] = React.useState<{ target: WorkTarget; from: WorkTarget | null } | null>(null);
  const open = opened?.target ?? null;
  const setOpen = (target: WorkTarget | null) =>
    setOpened(current => current?.target === target ? current : target && { target, from: current?.target ?? null });
  const lastShown = React.useRef(new Map<string, WorkTarget>());
  const [help, setHelp] = React.useState<{ skill: CitySkill; open: boolean } | null>(null);
  const hoverOpened = React.useRef<WorkTarget | null>(null);
  const beforeDrag = React.useRef<WorkTarget | null>(null);
  const [drag, setDrag] = React.useState<{ id: string; x: number; y: number; over: WorkTarget | null } | null>(null);
  const press = React.useRef<{ id: string; x: number; y: number; dragged: boolean; clientY?: number } | null>(null);
  const speciesOf = (id: string) => residents.find(resident => resident.id === id)?.pokemonTemplateId ?? "";
  const workOf = (id: string) => ({ bonus: city.bonuses[id] ?? 0, profile: city.profiles[id] ?? {}, grants: city.grants?.[speciesOf(id)] });
  const allowed = (id: string, target: WorkTarget) => !target.startsWith("skill:") || canWork(effectiveProfile(workOf(id)), target.slice(6) as CitySkill);
  /** What a resident adds where it works: half bonus on half skills, or the city's grant; Catalyst shows its strength. */
  const contribution = (id: string, target: WorkTarget) =>
    target.startsWith("skill:") && target !== "skill:catalyst" ? skillGrant(workOf(id), target.slice(6) as ProfileSkill) : city.bonuses[id] ?? 0;
  const totals = new Map<WorkTarget, number>();
  for (const [id, target] of Object.entries(city.assignments)) totals.set(target, (totals.get(target) ?? 0) + contribution(id, target));
  const placed = (target: WorkTarget) => residents.filter(resident => (city.assignments[resident.id] ?? "unassigned") === target);
  const name = (resident: Pokemon) => resident.nickname || resident.pokemonTemplate.name;

  const move = (id: string, target: WorkTarget) => {
    setSelected(null);
    if (!allowed(id, target)) return;
    if ((city.assignments[id] ?? "unassigned") !== target) work.mutate({ pokemonId: id, target: target === "unassigned" ? null : target });
  };
  const targetAt = (x: number, y: number) =>
    (document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-city-target]")?.dataset.cityTarget ?? null) as WorkTarget | null;

  React.useEffect(() => {
    if (!selected) return;
    const cancel = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) setSelected(null); };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [selected]);

  React.useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented && !selected) setOpen(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open, selected]);

  // Scroll the page while a dragged resident is held near the top or bottom edge.
  const dragging = !!drag;
  React.useEffect(() => {
    if (!dragging) return;
    let frame = requestAnimationFrame(function step() {
      const pointer = press.current;
      if (pointer?.dragged && pointer.clientY !== undefined) {
        const edge = 72;
        const y = pointer.clientY;
        const speed = y < edge ? -(edge - y) / 4 : y > window.innerHeight - edge ? (y - window.innerHeight + edge) / 4 : 0;
        if (speed) {
          window.scrollBy(0, speed);
          setDrag(current => current && { ...current, over: targetAt(current.x, current.y) });
        }
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [dragging]);

  // Open a skill once a resident that can work it rests over it, so passing over other tiles does not shift the layout.
  const dragOver = drag?.over;
  React.useEffect(() => {
    if (!drag || !dragOver?.startsWith("skill:") || !allowed(drag.id, dragOver)) return;
    const timer = window.setTimeout(() => {
      hoverOpened.current = null;
      setOpen(dragOver);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [dragOver]);

  const chip = (resident: Pokemon) => {
    const current = city.assignments[resident.id] ?? "unassigned";
    const bonus = contribution(resident.id, current);
    const half = current.startsWith("skill:") && !city.grants?.[resident.pokemonTemplateId] && city.profiles[resident.id]?.[current.slice(6) as ProfileSkill] === "half";
    return <button key={resident.id} type="button" draggable={false} aria-pressed={selected === resident.id}
      aria-label={`${name(resident)}${resident.shiny ? " (shiny)" : ""}, +${bonus}${half ? " (half bonus)" : ""}, ${targetLabel(current)}. ${selected === resident.id ? "Selected: choose where it works." : "Select to move."}`}
      className={cn("relative flex w-18 touch-none select-none flex-col items-center gap-0.5 rounded-xl bg-surface p-1 text-caption shadow-card outline-none focus-visible:outline-2 focus-visible:outline-focus cursor-grab",
        selected === resident.id ? "ring-2 ring-tint" : resident.shiny && shinyRing, drag?.id === resident.id && "opacity-40")}
      onPointerDown={event => {
        if (event.button !== 0) return;
        window.getSelection()?.removeAllRanges();
        // Capture at once so a fast flick that leaves the chip still drags it.
        event.currentTarget.setPointerCapture(event.pointerId);
        press.current = { id: resident.id, x: event.clientX, y: event.clientY, dragged: false };
      }}
      onDragStart={event => event.preventDefault()}
      onPointerMove={event => {
        const start = press.current;
        if (!start || start.id !== resident.id) return;
        if (!start.dragged && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 6) return;
        if (!start.dragged) {
          start.dragged = true;
          beforeDrag.current = open;
          setSelected(null);
        }
        start.clientY = event.clientY;
        setDrag({ id: resident.id, x: event.clientX, y: event.clientY, over: targetAt(event.clientX, event.clientY) });
      }}
      onPointerUp={event => {
        if (press.current?.dragged) {
          const target = targetAt(event.clientX, event.clientY);
          if (target) move(resident.id, target);
          // Keep the skill it landed in open; otherwise put back what was open before the drag.
          hoverOpened.current = null;
          setOpen(target?.startsWith("skill:") && allowed(resident.id, target) ? target : beforeDrag.current);
        }
        setDrag(null);
      }}
      onPointerCancel={() => {
        if (press.current?.dragged) setOpen(beforeDrag.current);
        press.current = null;
        setDrag(null);
      }}
      onClick={() => {
        if (press.current?.dragged) { press.current = null; return; }
        press.current = null;
        setSelected(selected === resident.id ? null : resident.id);
      }}>
      <Sprite image={resident.pokemonTemplate.image} set="box" shiny={resident.shiny} className="h-10 w-12 pointer-events-none" />
      <span className="w-full truncate text-center">{name(resident)}</span>
      <span className={cn("absolute -top-1.5 -right-1.5 rounded-full px-1.5 text-caption font-semibold tabular-nums", half ? "bg-tint/25 text-tint" : "bg-tint text-on-tint")}
        title={half ? "Half bonus: this species is only partly suited to this skill." : undefined}>+{bonus}</span>
    </button>;
  };

  const active = drag?.id ?? selected;
  const activeName = active ? name(residents.find(resident => resident.id === active)!) : "";
  const zone = (target: WorkTarget, header: React.ReactNode) => {
    const members = placed(target);
    const blocked = !!active && !allowed(active, target);
    const skill = target.startsWith("skill:") ? target.slice(6) as CitySkill : null;
    return <div key={target} id={skill ? `city-skill-${skill}` : undefined} data-city-target={target}
      className={cn("relative flex min-w-0 flex-col gap-2 rounded-xl bg-fill p-3 transition-[box-shadow,opacity]",
        blocked ? "opacity-40" : [drag?.over === target && "ring-2 ring-tint", selected && "ring-1 ring-tint/40"])}>
      {skill && <button type="button" aria-label={`About ${skillLabel(skill)}`} aria-haspopup="dialog" title={`What ${skillLabel(skill)} does and how to increase it`}
        onClick={() => setHelp({ skill, open: true })}
        className="absolute top-1 right-1 grid size-9 place-items-center rounded-full text-label-2 outline-none hover:bg-fill-strong hover:text-label focus-visible:outline-2 focus-visible:outline-focus lg:size-7">
        <Info aria-hidden className="size-4" />
      </button>}
      <div className={cn("flex items-center gap-2", skill && "pr-8")}>
        {skill ? <button type="button" tabIndex={-1} aria-hidden title={`What ${skillLabel(skill)} does and how to increase it`}
          onClick={() => setHelp({ skill, open: true })}
          className="-m-1 grid size-9 shrink-0 place-items-center rounded-lg outline-none hover:bg-fill-strong">
          <SkillIcon skill={skill} className="size-6" />
        </button>
          : target.startsWith("tag:") && <Tag aria-hidden className="size-5 shrink-0 text-tint" />}
        <button type="button" disabled={!selected || blocked} onClick={() => selected && move(selected, target)}
          aria-label={blocked ? `${activeName} cannot work ${targetLabel(target)}` : selected ? `Move ${activeName} to ${targetLabel(target)}` : targetLabel(target)}
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg text-left font-semibold outline-none focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default">
          {header}
        </button>
      </div>
      <div className="flex min-h-14 flex-wrap gap-2">
        {members.map(chip)}
        {!members.length && <span className="self-center text-footnote text-label-2">{target === "unassigned" ? "Every resident is working." : "Drop a Pokémon here"}</span>}
      </div>
    </div>;
  };

  const value = (target: WorkTarget) => {
    if (target === "skill:catalyst") {
      const types = POKEMON_TYPES.filter(type => city.catalysts[type]);
      return <span className="ml-auto flex flex-wrap justify-end gap-1">
        {types.map(type => <span key={type} title={`${formatEnumName(type)}: strength ${city.catalysts[type]}`}><TypePill type={type} size="sm" /></span>)}
        {!types.length && <span className="text-footnote font-normal text-label-2">No types</span>}
      </span>;
    }
    const total = totals.get(target) ?? 0;
    return <span className="ml-auto shrink-0 text-footnote tabular-nums text-label-2" title={total > city.limits.skill ? `Residents add ${total}; the city rank caps it at ${city.limits.skill}.` : undefined}>
      <span className="text-body font-semibold text-label">{Math.min(total, city.limits.skill)}</span> / {city.limits.skill}{total > city.limits.skill && " max"}
    </span>;
  };

  const dragged = drag && residents.find(resident => resident.id === drag.id);

  /** A skill as its icon, with its resident count above and its value below; tapping or hovering it opens its detail panel. */
  const tile = (target: WorkTarget) => {
    const skill = target.slice(6) as CitySkill;
    const count = placed(target).length;
    const blocked = !!active && !allowed(active, target);
    const expanded = open === target;
    const types = skill === "catalyst" ? POKEMON_TYPES.filter(type => city.catalysts[type]).length : 0;
    const total = totals.get(target) ?? 0;
    const shortValue = skill === "catalyst" ? `${types} ${types === 1 ? "type" : "types"}` : `value ${Math.min(total, city.limits.skill)} of ${city.limits.skill}`;
    return <button key={target} type="button" data-city-target={target} aria-expanded={expanded} aria-controls={expanded ? `city-skill-${skill}` : undefined}
      title={skillLabel(skill)}
      aria-label={blocked ? `${activeName} cannot work ${skillLabel(skill)}` : selected ? `Move ${activeName} to ${skillLabel(skill)}`
        : `${skillLabel(skill)}, ${count} ${count === 1 ? "resident" : "residents"}, ${shortValue}`}
      onPointerEnter={event => {
        if (event.pointerType !== "mouse" || drag || open === target) return;
        hoverOpened.current = target;
        setOpen(target);
      }}
      onClick={() => {
        if (selected) {
          if (!blocked) move(selected, target);
          hoverOpened.current = null;
          setOpen(target);
          return;
        }
        // The first click on a panel opened by hover pins it instead of closing it.
        if (hoverOpened.current === target) hoverOpened.current = null;
        else setOpen(expanded ? null : target);
      }}
      className={cn("flex min-w-0 flex-col items-center gap-1 rounded-xl bg-fill px-1 pt-1 pb-1.5 outline-none transition-[box-shadow,opacity,background-color] duration-200 hover:bg-fill-strong focus-visible:outline-2 focus-visible:outline-focus",
        expanded && "bg-fill-strong ring-2 ring-tint",
        blocked ? "opacity-40" : [drag?.over === target && "ring-2 ring-tint", selected && !expanded && "ring-1 ring-tint/40"])}>
      <span className={cn("min-w-5 rounded-full px-1.5 text-center text-caption font-semibold tabular-nums transition-colors", count ? "bg-tint text-on-tint" : "bg-surface text-label-2")}>{count}</span>
      <SkillIcon skill={skill} className={cn("size-7 transition-transform duration-200", expanded && "scale-110")} />
      <span className="hidden w-full truncate text-center text-caption font-semibold sm:block">{skillLabel(skill)}</span>
      <span className="text-caption whitespace-nowrap tabular-nums text-label-2" title={skill !== "catalyst" && total > city.limits.skill ? `Residents add ${total}; the city rank caps it at ${city.limits.skill}.` : undefined}>
        {skill === "catalyst" ? <><span className="font-semibold text-label">{types}</span> {types === 1 ? "type" : "types"}</>
          : <><span className="font-semibold text-label">{Math.min(total, city.limits.skill)}</span>/{city.limits.skill}</>}
      </span>
    </button>;
  };

  const skillGroup = (title: string, targets: WorkTarget[]) => {
    const current = open && targets.includes(open) ? open : null;
    if (current) lastShown.current.set(title, current);
    // Keep the last skill on screen while the panel closes.
    const shown = current ?? lastShown.current.get(title);
    const from = opened?.from && targets.includes(opened.from) ? opened.from : null;
    const direction = current && from ? Math.sign(targets.indexOf(current) - targets.indexOf(from)) : 0;
    return <div key={title} className="min-w-0"
      onPointerLeave={event => {
        if (event.pointerType !== "mouse" || drag || !hoverOpened.current || !targets.includes(hoverOpened.current)) return;
        hoverOpened.current = null;
        setOpen(null);
      }}>
      <h3 className="mb-3 text-subhead font-semibold text-label-2">{title}</h3>
      <div className="grid grid-cols-5 gap-2">{targets.map(tile)}</div>
      <div className={cn("-mx-1 grid transition-[grid-template-rows,visibility] duration-200 ease-out", current ? "grid-rows-[1fr]" : "invisible grid-rows-[0fr]")}>
        <div className="min-h-0 overflow-hidden">
          {shown && <div key={shown} className={cn("px-1 pt-2 pb-1", current && "animate-in fade-in-0 [--tw-duration:200ms] [--tw-ease:ease-out]",
            direction > 0 ? "slide-in-from-right-6" : direction < 0 ? "slide-in-from-left-6" : "slide-in-from-top-2")}>
            {zone(shown, <>
              <span className="min-w-0 truncate">{targetLabel(shown)}</span>
              {value(shown)}
            </>)}
          </div>}
        </div>
      </div>
    </div>;
  };

  return <section className={`${panel} space-y-4`}>
    <div>
      <h2 className="text-title-3 font-semibold">Skills & actions</h2>
      <p className="mt-1 text-footnote text-label-2">Each skill shows how many residents work it above its icon and its value below. Tap a skill to see its residents, then tap its icon or ⓘ to learn what it does and how to increase it.</p>
      <p className="mt-1 text-footnote text-label-2">Drag a resident onto a skill or action, or tap it and then tap where it works. A resident's species decides which skills it can work, at full or half bonus (see its Pokédex page; a pale badge marks half). The full bonus is: first stage +1, second +2, third +3, species that never evolve +2, legendaries +5. Catalyst takes any resident and adds no value: it provides its types to recipes that need them. {formatEnumName(city.rank)} cities cap every skill at {city.limits.skill}.</p>
    </div>
    {!residents.length ? <p>No residents yet. Add a Pokémon to put it to work.</p>
      : zone("unassigned", <><span>Unassigned</span><span className="ml-auto text-footnote font-normal text-label-2">{placed("unassigned").length} of {residents.length}</span></>)}
    <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
      {skillGroup("Crafting skills", CRAFTING_SKILLS.map(skill => `skill:${skill}` as const))}
      {skillGroup("Support skills", SUPPORT_SKILLS.map(skill => `skill:${skill}` as const))}
    </div>
    {city.tags.length > 0 && <div className="space-y-2">
      <h3 className="text-subhead font-semibold text-label-2">Actions</h3>
      <div className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {city.tags.map(tag => `tag:${tag}` as const).map(target => zone(target, <>
          <span className="min-w-0 truncate">{targetLabel(target)}</span>
          {value(target)}
        </>))}
      </div>
    </div>}
    {!city.tags.length && <p className="text-footnote text-label-2">Add custom actions below to assign residents to them too.</p>}
    {help && <SkillHelpSheet skill={help.skill} limit={city.limits.skill} open={help.open} onOpenChange={open => setHelp({ ...help, open })} />}
    {dragged && <div aria-hidden className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2" style={{ left: drag.x, top: drag.y }}>
      <Sprite image={dragged.pokemonTemplate.image} set="box" shiny={dragged.shiny} className="h-14 w-17 drop-shadow-lg" />
    </div>}
  </section>;
};

/** Every rank lists the 18 types in the same order, so they line up in columns from one rank to the next. */
const CityTypeOverview = ({ residents }: { residents: Pokemon[] }) => {
  const groups = cityRankGroups(residents);
  if (!groups.length) return <p>No residents yet. Add a Pokémon to get started.</p>;
  return <div className="divide-y divide-hairline">
    {groups.map(({ rank, population, types }) => <section key={rank} className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 xl:flex-row xl:items-center xl:gap-4">
      <h3 className="flex shrink-0 items-center gap-1.5 text-subhead font-semibold xl:w-28">
        <RankBall rank={rank} />{formatEnumName(rank)}
        <span className="ml-auto font-normal tabular-nums text-label-2">{population}</span>
      </h3>
      <ul className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-1.5">
        {types.map(({ type, count }) => <li key={type} className={cn("relative isolate flex h-6 items-center gap-1.5 overflow-hidden rounded-full bg-fill pr-2.5 pl-1 text-footnote font-semibold tabular-nums", !count && "text-label-2")}>
          {count > 0 && <span className="absolute inset-y-0 left-0 -z-10 rounded-full opacity-50" style={{ width: `calc(1.5rem + (100% - 1.5rem) * ${count / population})`, background: typeColor(type) }} />}
          <span className={cn("grid size-4 shrink-0 place-items-center rounded-full", !count && "opacity-40")} style={{ background: typeColor(type) }}><TypeIcon type={type} className="size-3" /></span>
          <span className="mr-auto truncate">{formatEnumName(type)}</span>
          <span className="shrink-0">{count}</span>
        </li>)}
      </ul>
    </section>)}
  </div>;
};

const CITY_VIEWS = [["overview", "Overview"], ["roster", "Pokémon roster"], ["settings", "Skills & actions"], ["crafting", "Crafting"]] as const;

type CityView = typeof CITY_VIEWS[number][0];

export const MyCityPage = () => {
  const { id } = useParams();
  // In the URL so the back link of a resident's sheet returns to the same view.
  const [params, setParams] = useSearchParams();
  const view = CITY_VIEWS.find(([entry]) => entry === params.get("tab"))?.[0] ?? "overview";
  return <>
    <PageHeader title="My City" actions={<CreateCity />}>
      <p className="text-subhead text-label-2">Manage your cities, their residents and what they can do.</p>
    </PageHeader>
    <div className="px-4 pb-8 lg:px-8">
      <CityWorkspace cityId={id} view={view} onView={next => setParams(next === "overview" ? {} : { tab: next }, { replace: true })} />
    </div>
  </>;
};

/** A campaign's cities, inside its page: the same workspace, limited to the campaign's cities. */
export const CampaignCities = ({ campaignId }: { campaignId: string }) => {
  const [params, setParams] = useSearchParams();
  const view = CITY_VIEWS.find(([entry]) => entry === params.get("view"))?.[0] ?? "overview";
  const cityPath = React.useCallback((id?: string) =>
    `/campaigns/${encodeURIComponent(campaignId)}?tab=cities${id ? `&city=${encodeURIComponent(id)}` : ""}`, [campaignId]);
  return <CityPathContext.Provider value={cityPath}>
    <CityWorkspace cityId={params.get("city") ?? undefined} campaignId={campaignId} view={view} onView={next => setParams(current => {
      const result = new URLSearchParams(current);
      if (next === "overview") result.delete("view");
      else result.set("view", next);
      return result;
    }, { replace: true })} />
  </CityPathContext.Provider>;
};

const CityWorkspace = ({ cityId, campaignId, view, onView }: { cityId?: string; campaignId?: string; view: CityView; onView: (view: CityView) => void }) => {
  const me = useMe().data?.email;
  const cities = useQuery({ queryKey: ["cities"], queryFn: ({ signal }) => apiFetch<City[]>({ url: "/cities", method: "get", signal }), refetchInterval: 5_000 });
  const pokemon = useQuery({ queryKey: ["pokemon", "city-roster"], queryFn: ({ signal }) => apiFetch<Pokemon[]>({ url: "/pokemon/all", method: "get", signal }) });
  const trainers = useQuery({ queryKey: ["trainers"], queryFn: ({ signal }) => apiFetch<Trainer[]>({ url: "/trainers", method: "get", signal }) });
  const cityPath = React.useContext(CityPathContext);
  const shown = campaignId ? cities.data?.filter(city => city.campaignId === campaignId) : cities.data;
  const city = cityId ? shown?.find(city => city.id === cityId) : shown?.[0];
  const residents = pokemon.data?.filter(pokemon => pokemon.cityId === city?.id) ?? [];
  const failed = cities.isError || pokemon.isError || trainers.isError;
  return <div className="space-y-5">
    {failed ? <div role="alert" className={panel}><p>Your city data could not be loaded.</p><button type="button" className={button({ variant: "tinted" })} onClick={() => { cities.refetch(); pokemon.refetch(); trainers.refetch(); }}>Try again</button></div> :
      !shown || !pokemon.data || !trainers.data ? <p role="status">Loading cities...</p> :
      !shown.length ? <div className={`${panel} flex flex-col items-center gap-3 py-10 text-center`}>
        <Building2 aria-hidden className="size-12 text-tint" />
        <h2 className="text-title-3 font-semibold">{campaignId ? "This campaign has no cities yet" : "Your first city starts here"}</h2>
        <p className="text-label-2">{campaignId
          ? "A campaign city can research and craft this campaign's Pokémon, moves, abilities and items. Share it with your players from Skills & actions."
          : "Create a city, then add Pokémon to see its types, ranks and capabilities."}</p>
        <CreateCity campaignId={campaignId} />
      </div> :
      !city ? <div className={panel}><p>This city was not found.</p><Link to={cityPath()} className={button({ variant: "tinted" })}>Back to cities</Link></div> : <>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-2 sm:max-w-80">City
            <CitySelect cities={shown} selected={city.id} />
          </label>
          <div className="flex flex-wrap gap-2">
            {campaignId && <CreateCity campaignId={campaignId} />}
            <AddPokemon key={city.id} city={city} cities={cities.data!} pokemon={pokemon.data} />
          </div>
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="City views">
          {CITY_VIEWS.map(([entry, label]) => <button key={entry} type="button" aria-pressed={view === entry} className={cn(button({ variant: view === entry ? "filled" : "gray" }), "shrink-0")} onClick={() => onView(entry)}>{label}</button>)}
        </div>
        {view === "overview" ? <>
          <section className={panel}>
            <CityHeading key={city.id} city={city} residentCount={residents.length} />
            {!campaignId && city.campaignId && <div className="mt-2 flex flex-wrap items-center gap-2">
              {city.campaign ? <Link to={`/campaigns/${encodeURIComponent(city.campaign.id)}?tab=cities&city=${encodeURIComponent(city.id)}`}
                className="inline-flex items-center gap-1 rounded-full bg-tint/10 px-2.5 py-0.5 text-footnote font-semibold text-tint"><Compass aria-hidden className="size-3.5" />{city.campaign.name}</Link>
                : <span className="rounded-full bg-fill px-2.5 py-0.5 text-footnote text-label-2">Campaign unavailable</span>}
            </div>}
            <h3 className="mt-3 mb-2 text-headline font-semibold">Capabilities <span className="text-footnote font-normal text-label-2">(max {city.limits.skill})</span></h3>
            <div className="flex flex-wrap gap-2">{CITY_SKILLS.filter(skill => skill !== "catalyst" && city.skills[skill] > 0).map(skill => <span key={skill} className="inline-flex items-center gap-2 rounded-xl bg-fill px-3 py-2"><SkillIcon skill={skill} />{skillLabel(skill)} {city.skills[skill]}</span>)}</div>
            {!CITY_SKILLS.some(skill => city.skills[skill] > 0) && <p className="text-label-2">No residents are working on city skills yet. Assign them in Skills & actions.</p>}
            {city.skills.catalyst > 0 && <div className="mt-3 flex flex-wrap items-center gap-2"><SkillIcon skill="catalyst" /><span>Catalyst types</span>
              {POKEMON_TYPES.filter(type => city.catalysts[type]).map(type => <span key={type} title={`Strength ${city.catalysts[type]}`}><TypePill type={type} size="sm" /></span>)}</div>}
            <div className="mt-3 flex flex-wrap gap-2">{city.tags.map(tag => <span key={tag} className="rounded-full bg-tint/10 px-3 py-1 text-tint">{tag}: {city.tagValues[tag] ?? 0}</span>)}</div>
            {!city.tags.length && <p className="mt-3 text-label-2">No custom actions yet. Add them in Skills & actions.</p>}
            {city.campaignId && <p className="mt-3 text-footnote text-label-2">{city.crafts.length} campaign {city.crafts.length === 1 ? "entry" : "entries"} to research and craft in Crafting.</p>}
          </section>
          <CityOverrides key={city.id} city={city} residents={residents} isLeader={!!me && city.members[0] === me} />
          <section className={panel}>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-headline font-semibold">Types</h2>
              <span className="text-subhead tabular-nums text-label-2">{residents.length} / {city.limits.residents} Pokémon</span>
            </div>
            <div aria-hidden className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-fill"><div className="h-full rounded-full bg-tint" style={{ width: `${residents.length / city.limits.residents * 100}%` }} /></div>
            <p className="mt-1.5 mb-3 text-footnote text-label-2">Each bar is that type's share of the Pokémon at that rank. Dual-type Pokémon count under both types.</p>
            <CityTypeOverview residents={residents} />
          </section>
        </> : view === "crafting" ? <CityCrafting key={city.id} city={city} trainers={trainers.data} residentCount={residents.length} /> : view === "settings" ? <>
          <CityWorkBoard city={city} residents={residents} />
          <CityMembers key={city.id} city={city} />
          <CitySettings key={`${city.id}:${city.tags.join("\n")}`} city={city} residentCount={residents.length} />
        </> :
          <section className={panel}><h2 className="mb-3 text-title-3 font-semibold">Pokémon roster ({residents.length})</h2>
            {!residents.length ? <p>No Pokémon assigned to this city.</p> : <ul className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
              {residents.map(resident => <ResidentCard key={resident.id} pokemon={resident} cityId={city.id} canDelete={city.members[0] === me} cities={cities.data!} trainers={trainers.data!} allPokemon={pokemon.data!} />)}
            </ul>}
          </section>}
      </>}
  </div>;
};

const CitySelect = ({ cities, selected }: { cities: City[]; selected: string }) => {
  const navigate = useNavigate();
  const cityPath = React.useContext(CityPathContext);
  return <select className={field} value={selected} onChange={event => navigate(cityPath(event.target.value))}>
    {cities.map(city => <option key={city.id} value={city.id}>
      {city.name}{city.campaign ? ` · ${city.campaign.name}` : ""}{city.members.length > 1 ? ` (shared with ${city.members.length - 1})` : ""}
    </option>)}
  </select>;
};

export const CityPokemonPage = () => {
  const { cityId, id } = useParams();
  return <PokemonProvider key={id} id={id!} editingMode="view">
    <PokemonSheet back={{ to: `/myCity/${cityId}?tab=roster`, label: "My City" }} />
  </PokemonProvider>;
};
