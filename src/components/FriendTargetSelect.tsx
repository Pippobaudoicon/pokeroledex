import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import type { Friend } from "../../shared/types";
import { cn } from "@/lib/utils";

export type FriendTarget = { email: string; trainerId?: string };

export const targetLabel = (friends: Friend[], target: FriendTarget) => {
  const trainer = friends.find((friend) => friend.email === target.email)?.trainers.find((entry) => entry.id === target.trainerId);
  return trainer ? `${trainer.name || "Unnamed trainer"} (${target.email})` : target.email;
};

const TargetRow = ({
  checked,
  label,
  hint,
  onSelect,
}: {
  checked: boolean;
  label: string;
  hint?: string;
  onSelect: () => void;
}) => (
  <label
    className={cn(
      "relative flex min-h-11 cursor-pointer items-center gap-3 border-b border-hairline px-3 py-2 text-left last:border-b-0 hover:bg-fill has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-focus lg:min-h-9",
      checked && "bg-tint/10 hover:bg-tint/15",
    )}
  >
    <input type="radio" name="friend-target" className="sr-only" checked={checked} onChange={onSelect} />
    <span className="min-w-0 flex-1">
      <span className={cn("block truncate text-body", checked && "font-semibold text-tint")}>{label}</span>
      {hint && <span className="block text-footnote text-label-2">{hint}</span>}
    </span>
    <Check aria-hidden className={cn("size-4.5 shrink-0 text-tint", !checked && "invisible")} strokeWidth={2.5} />
  </label>
);

/** Picks a friend's trainer, or with `allowAccount` the friend's account itself. */
export const FriendTargetSelect = ({
  friends,
  value,
  onChange,
  allowAccount = false,
  className,
}: {
  friends: Friend[];
  value: FriendTarget | null;
  onChange: (target: FriendTarget | null) => void;
  allowAccount?: boolean;
  className?: string;
}) => {
  const choices = friends.filter((friend) => allowAccount || friend.trainers.length);
  if (!choices.length)
    return (
      <p className="text-footnote text-label-2">
        {friends.length ? "Your friends have no trainers yet." : "You have no friends to send to yet."}{" "}
        <Link to="/friends" className="text-tint underline">
          Add friends
        </Link>
      </p>
    );
  const isSelected = (email: string, trainerId?: string) => value?.email === email && value.trainerId === trainerId;
  return (
    <div role="radiogroup" aria-label="Send to" className={cn("max-h-[min(50vh,360px)] w-full min-w-0 overflow-y-auto overscroll-contain text-left", className)}>
      {choices.map((friend) => (
        <section key={friend.email} className="mb-3 last:mb-0">
          <h3 title={friend.email} className="truncate px-3 pb-1 text-footnote font-medium text-label-2">
            {friend.email}
          </h3>
          <div className="overflow-hidden rounded-xl bg-fill/60">
            {allowAccount && (
              <TargetRow
                checked={isSelected(friend.email)}
                label="Their Pokémon"
                hint="No trainer, goes to My Pokémon"
                onSelect={() => onChange({ email: friend.email })}
              />
            )}
            {friend.trainers.map((trainer) => (
              <TargetRow
                key={trainer.id}
                checked={isSelected(friend.email, trainer.id)}
                label={trainer.name || "Unnamed trainer"}
                onSelect={() => onChange({ email: friend.email, trainerId: trainer.id })}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};
