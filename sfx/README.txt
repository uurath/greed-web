Sound effects for Greed. Name each file after its event, as .mp3, .ogg or .wav, then run
python3 build.py (it embeds them into dist/ and writes sfx/index.json). Missing files are silent.
Short sounds work best (under 1 second, except win). Keep each file under about 200 KB.

tap            any move button
card-play      a card is played from hand or Stash
draw           you draw a card (it flies into your hand)
attack         an attack is declared
hit            a Hero, Companion or monster takes damage
block          Armor soaks up a hit (no Health lost)
heal           something heals
death          a Hero or Companion dies
monster-death  a monster dies
coin           you gain loot
loot-loss      you lose loot
room-flip      an Encounter flips
flee           a player Flees
trap           a Trap springs
shuffle        a mulligan shuffles a hand back
save           a last Hero is saved
turn           a new turn starts
win            the game ends
chat           a chat message arrives in an online room
