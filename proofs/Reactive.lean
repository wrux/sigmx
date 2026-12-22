import Lean.Data.Json
import Lean.Elab.Command
import Lean.Util.CollectAxioms

/- One initially subscribed observer. A write supplies the current source
   value. None disposes the observer, including any work already queued. -/
namespace Reactive

structure Observer where
  value : Nat
  live : Bool
  queued : Bool

def step (s : Observer) : Option Nat → Observer
  | none => ⟨s.value, false, false⟩
  | some n => ⟨n, s.live, s.queued || (s.live && n != s.value)⟩

def latest (start : Nat) (xs : List (Option Nat)) : Nat :=
  (xs.filterMap id).getLast?.getD start

-- Independent whole-batch description. A version changes if any value
-- differs from the starting value, even when the last write restores it.
theorem drain (s : Observer) (xs : List (Option Nat)) (ok : s.queued = true → s.live = true) :
    let out := xs.foldl step s
    out.value = latest s.value xs ∧
    out.live = (s.live && !xs.contains none) ∧
    out.queued = (out.live && (s.queued || xs.any (· != some s.value))) := by
  induction xs generalizing s with
  | nil => cases h : s.queued <;> simp_all [latest]
  | cons x xs ih =>
    have next : (step s x).queued = true → (step s x).live = true := by
      cases x <;> cases h : s.live <;> cases q : s.queued <;> simp_all [step]
    obtain ⟨value, live, queued⟩ := ih (step s x) next
    simp only [List.foldl_cons]
    refine ⟨value.trans ?_, live.trans ?_, queued.trans ?_⟩
    · cases x <;> simp only [step, latest, List.filterMap_cons, id]
      cases xs.filterMap id <;> simp [List.getLast?, List.getLast]
    · cases x <;> simp [step, List.contains_cons, Bool.and_assoc]
    · rw [live]
      cases x with
      | none => simp [step]
      | some n =>
        by_cases h : n = s.value
        · simp [step, h]
        · cases hl : s.live <;> simp [step, hl, h, show (n != s.value) = true by simpa using h]

def direct (s : Observer) : List Nat := if s.queued then [s.value] else []

def derived (f : Nat → Nat) (start : Nat) (s : Observer) : List Nat :=
  if s.queued && f s.value != f start then [f s.value] else []

theorem disposed (start : Nat) (xs : List (Option Nat)) (h : none ∈ xs) :
    (xs.foldl step ⟨start, true, false⟩).queued = false := by
  obtain ⟨_, live, queued⟩ := drain ⟨start, true, false⟩ xs (by simp)
  simp [queued, live, h]

theorem computed (f : Nat → Nat) (start : Nat) (xs : List (Option Nat)) :
    derived f start (xs.foldl step ⟨start, true, false⟩) =
      if none ∉ xs ∧ f (latest start xs) ≠ f start then [f (latest start xs)] else [] := by
  obtain ⟨value, live, queued⟩ := drain ⟨start, true, false⟩ xs (by simp)
  have changed (h : f (latest start xs) ≠ f start) : xs.any (· != some start) = true := by
    apply Decidable.byContradiction
    intro no
    have all : ∀ x ∈ xs, x = some start := by simpa [List.any_eq_true] using no
    apply h
    unfold latest
    cases g : (xs.filterMap id).getLast? with
    | none => rfl
    | some n =>
      have mem := List.mem_of_getLast? g
      obtain ⟨x, hx, eq⟩ := List.mem_filterMap.mp mem
      simp [all x hx] at eq
      simp [eq]
  unfold derived
  rw [queued, live, value]
  by_cases h : f (latest start xs) = f start
  · simp [h]
  · simp [h, changed h]

-- Two computed branches share a source. Recompute their join only when
-- either branch changes, then suppress unchanged results at the join.
def diamond (f g : Nat → Nat) (join : Nat → Nat → Nat) (start : Nat) (s : Observer) :=
  if (derived f start s).isEmpty && (derived g start s).isEmpty then []
  else if join (f s.value) (g s.value) = join (f start) (g start) then []
  else [join (f s.value) (g s.value)]

theorem diamond_correct (f g : Nat → Nat) (join : Nat → Nat → Nat)
    (start : Nat) (s : Observer) :
    diamond f g join start s = derived (fun n => join (f n) (g n)) start s := by
  by_cases q : s.queued = true
  · by_cases a : f s.value = f start <;> by_cases b : g s.value = g start <;>
      simp [diamond, derived, q, a, b, beq_iff_eq, bne_iff_ne]
  · simp [diamond, derived, q]

-- A flat store path uses the same dirty bit. Reserve zero for absence,
-- so deleting a value participates in the batch just like writing it.
def patch (start : Nat) (writes : List Nat) : List Nat :=
  direct ((writes.map some).foldl step ⟨start, true, false⟩)

theorem patch_replay (start : Nat) (writes : List Nat) :
    (patch start writes).getLast?.getD start = writes.getLast?.getD start := by
  obtain ⟨value, live, queued⟩ := drain ⟨start, true, false⟩ (writes.map some) (by simp)
  have clean : (writes.map some).contains none = false := by simp
  have final : latest start (writes.map some) = writes.getLast?.getD start := by
    unfold latest
    have eq : (writes.map some).filterMap id = writes := by
      clear value live queued clean
      induction writes with
      | nil => rfl
      | cons a as ih => simp only [List.map_cons, List.filterMap_cons, id, ih]
    rw [eq]
  unfold patch direct
  rw [queued, live, clean, value, final]
  split
  · rfl
  next h =>
    have all : ∀ x ∈ writes, x = start := by simpa [List.any_eq_true] using h
    cases g : writes.getLast? with
    | none => rfl
    | some n => simp [all n (List.mem_of_getLast? g)]

def patches (batches : List (List (Option Nat))) : List (List Nat) :=
  let (_, rows) := batches.foldl (fun (start, rows) xs =>
    let writes := xs.map (fun x => x.elim 0 Nat.succ)
    (writes.getLast?.getD start, patch start writes :: rows)) (0, [])
  rows.reverse

def trace (batches : List (List (Option Nat))) : List (List Nat × List Nat × List Nat) :=
  let (_, rows) := batches.foldl (fun (s, rows) xs =>
    let out := xs.foldl step { s with queued := false }
    let joined := diamond (· % 2) (· / 2) Nat.add s.value out
    (out, (direct out, derived (· % 2) s.value out, joined) :: rows))
    (Observer.mk 0 true false, [])
  rows.reverse

end Reactive

open Lean in
run_cmd do
  for name in [``Reactive.drain, ``Reactive.disposed, ``Reactive.computed,
               ``Reactive.diamond_correct, ``Reactive.patch_replay] do
    for ax in ← collectAxioms name do
      unless [``propext, ``Quot.sound].contains ax do
        throwError "{name} depends on unexpected axiom {ax}"

def main : IO Unit := do
  let line ← (← IO.getStdin).getLine
  let cases : List (List (List (Option Nat))) ← IO.ofExcept (Lean.Json.parse line >>= Lean.fromJson?)
  IO.println (Lean.toJson (cases.map fun xs => (Reactive.trace xs, Reactive.patches xs))).compress
