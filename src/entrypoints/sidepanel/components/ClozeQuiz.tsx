import { useState } from 'react';
import { CLOZE_BLANK } from '../../../core/constants';
import type { ClozeExercise } from '../../../core/types';
import { recordCorrectAnswer } from '../../../services/db';
import { answersMatch } from '../../../services/textProcessor';
import { btn, inputClass } from '../lib';

type Result = 'correct' | 'wrong' | 'revealed';

function Exercise({ exercise, index }: { exercise: ClozeExercise; index: number }) {
  const [value, setValue] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [recorded, setRecorded] = useState(false);

  const [before, after] = (() => {
    const at = exercise.questionSentence.indexOf(CLOZE_BLANK);
    if (at < 0) return [exercise.questionSentence, ''];
    return [
      exercise.questionSentence.slice(0, at),
      exercise.questionSentence.slice(at + CLOZE_BLANK.length),
    ];
  })();

  const check = () => {
    if (!value.trim()) return;
    if (answersMatch(value, exercise.answer)) {
      setResult('correct');
      // Count progress once per exercise per session, and never after revealing.
      if (!recorded) {
        setRecorded(true);
        void recordCorrectAnswer(exercise.itemId);
      }
    } else {
      setResult('wrong');
    }
  };

  const reveal = () => {
    setRecorded(true);
    setResult('revealed');
  };

  return (
    <li className="space-y-2 rounded-lg border border-slate-200 p-2">
      <p className="text-sm">
        <span className="mr-1 text-slate-400">{index + 1}.</span>
        {before}
        <span className="font-semibold text-blue-700">
          {result === 'correct' || result === 'revealed' ? exercise.answer : '_____'}
        </span>
        {after}
      </p>
      {showHint && exercise.hint && <p className="text-xs text-slate-500">Hint: {exercise.hint}</p>}
      {result !== 'correct' && result !== 'revealed' && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            check();
          }}
        >
          <input
            className={inputClass}
            value={value}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setValue(e.target.value);
              if (result === 'wrong') setResult(null);
            }}
            placeholder="Your answer"
          />
          <button type="submit" className={btn.primary}>
            Check
          </button>
        </form>
      )}
      <div className="flex items-center gap-1 text-xs">
        {result === 'correct' && <span className="flex-1 text-green-700">Correct!</span>}
        {result === 'wrong' && <span className="flex-1 text-red-600">Not quite. Try again.</span>}
        {result === 'revealed' && <span className="flex-1 text-slate-500">Answer shown.</span>}
        {result === null && <span className="flex-1" />}
        {exercise.hint && !showHint && result !== 'correct' && (
          <button type="button" className={btn.ghost} onClick={() => setShowHint(true)}>
            Hint
          </button>
        )}
        {result !== 'correct' && result !== 'revealed' && (
          <button type="button" className={btn.ghost} onClick={reveal}>
            Show answer
          </button>
        )}
      </div>
    </li>
  );
}

export function ClozeQuiz({ exercises }: { exercises: ClozeExercise[] }) {
  if (exercises.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      <h2 className="text-sm font-semibold">Fill in the blanks</h2>
      <ol className="mt-2 space-y-2">
        {exercises.map((exercise, index) => (
          <Exercise key={`${exercise.itemId}-${index}`} exercise={exercise} index={index} />
        ))}
      </ol>
    </section>
  );
}
