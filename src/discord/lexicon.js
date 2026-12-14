/* Vocabulary for the Zork-style text parser.

   Verbs are canonicalised here; objects stay raw phrases until the resolver
   matches them against the acting player's inventory and visible surroundings. */

export const CORE_VERBS = ["examine", "pickup", "drop", "combine", "cast", "use"];
export const META_VERBS = ["look", "inventory", "status", "whoami", "help"];
export const SUPPORTED_VERBS = [...CORE_VERBS, ...META_VERBS];

/* Longest phrases must be tried first: "look at" before "look", "put down"
   before "put", "pick up" before "pick". */
export const VERB_PHRASES = [
  { phrase: "look around", verb: "look" },
  { phrase: "look at", verb: "examine" },
  { phrase: "pick up", verb: "pickup" },
  { phrase: "put down", verb: "drop" },
  { phrase: "examine", verb: "examine" },
  { phrase: "inspect", verb: "examine" },
  { phrase: "check", verb: "examine" },
  { phrase: "combine", verb: "combine" },
  { phrase: "craft", verb: "combine" },
  { phrase: "pickup", verb: "pickup" },
  { phrase: "discard", verb: "drop" },
  { phrase: "inventory", verb: "inventory" },
  { phrase: "status", verb: "status" },
  { phrase: "whoami", verb: "whoami" },
  { phrase: "invoke", verb: "cast" },
  { phrase: "light", verb: "use" },
  { phrase: "unlock", verb: "use" },
  { phrase: "apply", verb: "use" },
  { phrase: "stats", verb: "status" },
  { phrase: "help", verb: "help" },
  { phrase: "take", verb: "pickup" },
  { phrase: "grab", verb: "pickup" },
  { phrase: "drop", verb: "drop" },
  { phrase: "cast", verb: "cast" },
  { phrase: "use", verb: "use" },
  { phrase: "look", verb: "look" },
  { phrase: "put", verb: "drop" },
  { phrase: "get", verb: "pickup" },
  { phrase: "inv", verb: "inventory" },
  { phrase: "x", verb: "examine" },
  { phrase: "i", verb: "inventory", exactOnly: true },
  { phrase: "l", verb: "look", exactOnly: true },
  { phrase: "?", verb: "help", exactOnly: true },
].sort((a, b) => b.phrase.length - a.phrase.length);

export const UNSUPPORTED_VERBS = new Set([
  "go", "move", "walk", "run", "travel", "enter", "exit", "climb", "north", "south", "east", "west",
  "up", "down", "n", "s", "e", "w", "u", "d", "open", "close", "lock", "attack", "kill", "hit",
  "strike", "fight", "talk", "speak", "say", "wait", "sleep", "rest", "search", "listen", "smell",
  "read", "give", "throw", "wear", "wield", "equip", "unequip", "buy", "sell",
]);

export const UNSUPPORTED_HINTS = {
  open: "Try \"use <key> on <thing>\" or \"examine <thing>\".",
  close: "Try \"examine <thing>\" or \"drop <thing>\".",
  lock: "Try \"use <key> on <thing>\".",
  go: "Movement/room travel is not part of the text map interface yet.",
  move: "Movement/room travel is not part of the text map interface yet.",
  walk: "Movement/room travel is not part of the text map interface yet.",
  travel: "Movement/room travel is not part of the text map interface yet.",
  north: "Movement/room travel is not part of the text map interface yet.",
  south: "Movement/room travel is not part of the text map interface yet.",
  east: "Movement/room travel is not part of the text map interface yet.",
  west: "Movement/room travel is not part of the text map interface yet.",
  attack: "Combat is handled in the VTT combat tracker, not by text yet.",
  kill: "Combat is handled in the VTT combat tracker, not by text yet.",
  hit: "Combat is handled in the VTT combat tracker, not by text yet.",
  talk: "Conversation/NPC dialogue is not part of the text interface yet.",
  wait: "Time advances through the VTT clock/timers, not a text wait yet.",
};

export const PREPOSITIONS = ["with", "on", "to", "in", "into", "at", "from"];
export const OBJECT_LIST_SEPARATOR = "and";
export const PRONOUNS = new Set(["it", "him", "her", "them"]);
export const ARTICLES = new Set(["the", "a", "an", "my", "your"]);
export const COMMAND_SEPARATORS = [";", ".", "then"];
export const AVAILABLE_HINT = "Available: look, examine, take, drop, use, combine, cast, inventory, status, whoami, help.";
