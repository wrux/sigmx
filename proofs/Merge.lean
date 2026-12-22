import Lean.Data.Json
import Lean.Elab.Command
import Lean.Util.CollectAxioms

/- A store is a lookup function. A namespace can outlive its last child.
   Flatten nonempty nested patches into ordered paths before applying them. -/
namespace Merge

abbrev Path := List String
inductive Cell where
  | absent | branch | leaf (value : Nat)
  deriving BEq, DecidableEq
abbrev Store := Path → Cell

structure Write where
  path : Path
  value : Option Nat
  missing : Bool
  deriving Lean.FromJson

def valid (p : Path) : Bool :=
  !p.isEmpty && p.all fun k => !["", "__proto__", "prototype", "constructor"].contains k

def parents (p : Path) := (List.range p.length).map (fun n => p.take n)

def blocked (s : Store) (p : Path) : Bool :=
  decide (s p ≠ .absent) || (parents p).any fun q => match s q with
    | .leaf _ => true
    | _ => false

def apply (s : Store) (w : Write) : Store :=
  if !valid w.path || (w.missing && blocked s w.path) then s
  else fun q =>
    if q = w.path then w.value.elim Cell.absent Cell.leaf
    else if (parents w.path).contains q then .branch
    else if (parents q).contains w.path then .absent
    else s q

theorem rejected (s : Store) (w : Write) (h : valid w.path = false) :
    apply s w = s := by simp [apply, h]

theorem unrelated (s : Store) (w : Write) (q : Path) (hne : q ≠ w.path)
    (a : q ∉ parents w.path) (b : w.path ∉ parents q) :
    apply s w q = s q := by unfold apply; split <;> simp [hne, a, b]

theorem last_write (s : Store) (ws : List Write) (p : Path) (v : Option Nat)
    (h : valid p = true) :
    (ws ++ [Write.mk p v false]).foldl apply s p = v.elim Cell.absent Cell.leaf := by
  simp [List.foldl_append, apply, h]

-- A well-formed store has a namespace at each ancestor of a leaf.
theorem preserve (s : Store) (w : Write) (q : Path) (v : Nat)
    (h : s q = .leaf v) (m : w.missing = true)
    (above : ∀ p ∈ parents q, s p = .branch) : apply s w q = .leaf v := by
  by_cases same : q = w.path
  · subst q
    simp [apply, blocked, h, m]
  by_cases below : q ∈ parents w.path
  · have found : blocked s w.path = true := by
      unfold blocked
      apply Bool.or_eq_true_iff.mpr
      right
      exact List.any_eq_true.mpr ⟨q, below, by simp [h]⟩
    simp [apply, found, m, h]
  by_cases parent : w.path ∈ parents q
  · simp [apply, blocked, above _ parent, m, h]
  rw [unrelated s w q same below parent, h]

-- Repeating a replacement or removal without defaults has no further effect.
theorem idempotent (s : Store) (w : Write) (h : w.missing = false) :
    apply (apply s w) w = apply s w := by
  funext q
  simp only [apply, h, Bool.false_and, Bool.or_false]
  by_cases validPath : valid w.path = true
  · simp [validPath]
    repeat first | rfl | split
  · simp [validPath]

def observe (s : Store) (p : Path) : Int :=
  match s p with
  | .absent => -2
  | .branch => -1
  | .leaf n => n

def trace (paths : List Path) (ws : List Write) : List (List Int) :=
  let initial : Store := fun p => if p.isEmpty then .branch else .absent
  let (_, rows) := ws.foldl (fun (s, rows) w =>
    let next := apply s w
    (next, paths.map (observe next) :: rows)) (initial, [])
  rows.reverse

end Merge

open Lean in
run_cmd do
  for name in [``Merge.rejected, ``Merge.unrelated, ``Merge.last_write,
               ``Merge.preserve, ``Merge.idempotent] do
    for ax in ← collectAxioms name do
      unless [``propext, ``Quot.sound].contains ax do
        throwError "{name} depends on unexpected axiom {ax}"

def main : IO Unit := do
  let line ← (← IO.getStdin).getLine
  let input : List Merge.Path × List (List Merge.Write) ←
    IO.ofExcept (Lean.Json.parse line >>= Lean.fromJson?)
  IO.println (Lean.toJson (input.2.map (Merge.trace input.1))).compress
