import Lean.Data.Json
import Lean.Elab.Command
import Lean.Util.CollectAxioms

/-! Server-sent event framing after text decoding. A blank line ends a block.
    As in readEvents, the remaining block is dispatched at EOF, even if empty. -/
namespace StreamModel

-- Whole-input specification. Consume CRLF as a pair before handling a bare CR.
def normalize : List Char → List Char
  | [] => []
  | '\r' :: '\n' :: cs => '\n' :: normalize cs
  | '\r' :: cs => '\n' :: normalize cs
  | c :: cs => c :: normalize cs

def splitBlocks : List Char → List Char → List (List Char)
  | [], acc => [acc.reverse]
  | '\n' :: '\n' :: cs, acc => acc.reverse :: splitBlocks cs []
  | c :: cs, acc => splitBlocks cs (c :: acc)

-- Incremental reader. Only one character of lookbehind per stage is needed.
-- Completed blocks and the current block are stored in reverse for constant-time prepends.
structure Blocks where
  done : List (List Char) := []
  current : List Char := []
  lf : Bool := false

def release (b : Blocks) := if b.lf then '\n' :: b.current else b.current

def feed (b : Blocks) (c : Char) : Blocks :=
  if c == '\n' then
    if b.lf then { done := b.current.reverse :: b.done }
    else { b with lf := true }
  else { done := b.done, current := c :: release b }

def finish (b : Blocks) : List (List Char) := b.done.reverse ++ [(release b).reverse]

abbrev Reader := Bool × Blocks

def step (s : Reader) (c : Char) : Reader :=
  if c == '\r' then (true, feed s.2 '\n')
  else if s.1 && c == '\n' then (false, s.2)
  else (false, feed s.2 c)

def read (chunks : List (List Char)) :=
  finish (chunks.foldl (fun s chunk => chunk.foldl step s) (false, {})).2

theorem noLF (cs : List Char) (b : Blocks) (h : cs.head? ≠ some '\n') :
    (cs.foldl step (true, b)).2 = (cs.foldl step (false, b)).2 := by
  cases cs with
  | nil => rfl
  | cons c cs =>
    simp at h
    simp [step, h]

theorem normalize_correct (cs : List Char) (b : Blocks) :
    (cs.foldl step (false, b)).2 = (normalize cs).foldl feed b := by
  fun_induction normalize cs generalizing b
  case case1 => rfl
  case case2 cs ih => exact ih (feed b '\n')
  case case3 cs h ih =>
    have ne : cs.head? ≠ some '\n' := by
      cases cs <;> simp_all
    rw [normalize] <;> try assumption
    exact (noLF cs (feed b '\n') ne).trans (ih _)
  case case4 c cs _ h ih =>
    rw [normalize] <;> try assumption
    have ne : c ≠ '\r' := h
    simp [step, ne, ih]

-- A pending LF can be put back in the block unless the next character is LF.
theorem singleLF (cs current : List Char) (done : List (List Char)) (h : cs.head? ≠ some '\n') :
    finish (cs.foldl feed ⟨done, current, true⟩) =
    finish (cs.foldl feed ⟨done, '\n' :: current, false⟩) := by
  cases cs with
  | nil => rfl
  | cons c cs =>
    simp at h
    simp [feed, release, h]

theorem split_correct (cs current : List Char) (done : List (List Char)) :
    finish (cs.foldl feed ⟨done, current, false⟩) =
    done.reverse ++ splitBlocks cs current := by
  fun_induction splitBlocks cs current generalizing done
  case case1 => rfl
  case case2 cs current ih =>
    simp [splitBlocks, feed, ih]
  case case3 c cs current h ih =>
    rw [splitBlocks] <;> try assumption
    by_cases nl : c = '\n'
    · subst c
      have ne : cs.head? ≠ some '\n' := by
        cases cs <;> simp_all
      exact (singleLF cs current done ne).trans (ih _)
    · simp [feed, release, nl, ih]

theorem chunks_fold (chunks : List (List Char)) (s : Reader) :
    chunks.foldl (fun r chunk => chunk.foldl step r) s = chunks.flatten.foldl step s := by
  induction chunks generalizing s with
  | nil => rfl
  | cons chunk chunks ih => simp [ih, List.foldl_append]

theorem correct (chunks : List (List Char)) :
    read chunks = splitBlocks (normalize chunks.flatten) [] := by
  unfold read
  rw [chunks_fold, normalize_correct]
  exact split_correct _ [] []

theorem chunk_invariant (a b : List (List Char)) (same : a.flatten = b.flatten) :
    read a = read b := by rw [correct, correct, same]

end StreamModel

-- Check transitive dependencies, including any new helper lemmas.
open Lean in
run_cmd do
  for theoremName in [``StreamModel.correct, ``StreamModel.chunk_invariant] do
    for dependency in ← collectAxioms theoremName do
      unless [``propext, ``Quot.sound].contains dependency do
        throwError "{theoremName} depends on unexpected axiom {dependency}"

-- Execute the proved reader on the decoded chunks supplied by the Node check.
def main : IO Unit := do
  let input ← (← IO.getStdin).getLine
  let cases : List (List String) ← IO.ofExcept (Lean.Json.parse input >>= Lean.fromJson?)
  let blocks := cases.map fun chunks =>
    (StreamModel.read (chunks.map String.toList)).map String.mk
  IO.println (Lean.toJson blocks).compress
