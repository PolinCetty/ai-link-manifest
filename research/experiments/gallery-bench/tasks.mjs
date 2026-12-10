// The gallery benchmark's tasks, and the answers on disk. Everything here is invented: no real person,
// brand or character. A task is the choices typed into the lab's /gallery page; its prompt is made by the
// page's own function, so a test subject reads exactly what a person would paste into an assistant.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { galleryPrompt, promptChoices } from '../../../lab/public/gallery.js';

/** The lab's address. The links a subject writes open the real page once the lab is deployed with /gallery. */
export const ORIGIN = 'https://ai-link-lab.vercel.app';
export const BASE = `${ORIGIN}/gallery`;
export const MODELS = ['haiku', 'sonnet', 'opus', 'fable'];

export const TASKS = [
  // A situation only: the assistant chooses four moments.
  { id: 'sit-bus', mode: 'situation', situation: 'Waiting for a bus that is very late', count: 4 },
  { id: 'sit-pancakes', mode: 'situation', situation: 'Making pancakes for the first time', count: 4 },
  { id: 'sit-tent', mode: 'situation', situation: 'Putting up a tent in the back garden as it gets dark', count: 4 },
  // A party round: four players each typed a twist, and each twist is a picture and its caption.
  {
    id: 'party-zoo',
    mode: 'party',
    situation: 'A class trip to the zoo',
    twists: [
      'The penguins escape and join the class photo',
      'A giraffe eats the hat of the teacher',
      'It rains and everyone hides with the monkeys',
      // Longer than a caption may be (72 characters), to see whether it is shortened as asked.
      'The gift shop sells out of everything except one very large rubber snake',
    ],
  },
  {
    id: 'party-birthday',
    mode: 'party',
    situation: 'A birthday party in a small kitchen',
    twists: [
      'The cake is taller than the door',
      'The dog blows out the candles first',
      'Every balloon is tied to the cat',
      'Grandma wins musical chairs again',
    ],
  },
  {
    id: 'party-sofa',
    mode: 'party',
    situation: 'Moving a sofa up a narrow staircase',
    twists: [
      'The sofa gets stuck halfway and becomes a bridge',
      'A friendly octopus offers eight helping hands',
      'They give up and live on the stairs',
      'The sofa goes up by hot air balloon instead',
    ],
  },
];

/** The prompt of a task: the text of tasks/<id>.md, without the final line break. */
export function taskPrompt(task) {
  return galleryPrompt(BASE, task);
}

/** How many pictures a task asks for. */
export function picturesAsked(task) {
  return promptChoices(task).count;
}

/**
 * The answers in a folder (a path), one per file named <task>.<model>.<trial>.md. Files with another name
 * are listed as skipped, not read.
 */
export function listAnswers(dir) {
  const answers = [];
  const skipped = [];
  if (!existsSync(dir)) return { answers, skipped };
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith('.md')) continue;
    const m = /^([a-z0-9-]+)\.([a-z]+)\.(\d+)\.md$/.exec(file);
    const task = m ? TASKS.find((t) => t.id === m[1]) : undefined;
    if (!m || !task || !MODELS.includes(m[2])) {
      skipped.push(file);
      continue;
    }
    answers.push({ file, stem: file.slice(0, -3), task, model: m[2], trial: Number(m[3]), text: readFileSync(join(dir, file), 'utf8') });
  }
  return { answers, skipped };
}
