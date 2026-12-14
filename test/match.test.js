import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileLike, matchLevel, suggest, words, EXACT, SIMILAR, NONE } from '../public/js/match.js';

const level = (like, dish) => matchLevel(compileLike(like), dish);

test('spelling variants normalise together', () => {
  assert.deepEqual(words('Mac n Cheese'), words('Macaroni & Cheese'));
  assert.deepEqual(words("mac 'n' cheese"), ['mac', 'and', 'cheese']);
  assert.deepEqual(words('Chicken Parm'), words('chicken parmigiana'));
  assert.deepEqual(words('nuggets'), ['nugget']);
  assert.deepEqual(words('Potatoes'), ['potato']);
});

test('the core of a like', () => {
  assert.deepEqual(compileLike('smoked gouda mac n cheese').head, ['mac', 'cheese']);
  assert.deepEqual(compileLike('steamed baby carrots').head, ['carrot']);
  assert.deepEqual(compileLike('vanilla ice cream').head, ['ice', 'cream']);
  assert.deepEqual(compileLike('mac and cheese with bacon').head, ['mac', 'cheese']);
  assert.equal(compileLike('carrots').head, null); // one word: nothing looser to fall back to
});

test('exact means every word is there', () => {
  assert.equal(level('smoked gouda mac n cheese', 'Smoked Gouda Macaroni & Cheese'), EXACT);
  assert.equal(level('steamed baby carrots', 'Simply Steamed Baby Carrots'), EXACT);
  assert.equal(level('chicken parm', 'Unbreaded Baked Chicken Parmesan'), EXACT);
  assert.equal(level('carrots', 'Roasted Carrots'), EXACT);
});

test('similar means the core food is there', () => {
  assert.equal(level('smoked gouda mac n cheese', 'Macaroni & Cheese'), SIMILAR);
  assert.equal(level('smoked gouda mac n cheese', 'Macaroni & Sharp Cheddar Cheese'), SIMILAR);
  assert.equal(level('steamed baby carrots', 'Steamed Peas & Carrots'), SIMILAR);
  assert.equal(level('steamed baby carrots', 'Cumin Roasted Carrots'), SIMILAR);
  assert.equal(level('chicken parm', 'Breaded Eggplant Parmesan'), SIMILAR);
});

test('no match on stray letters or unrelated words', () => {
  assert.equal(level('mac n cheese', 'Lemon Sumac Chicken'), NONE);
  assert.equal(level('smoked gouda mac n cheese', 'Grilled Cheese Sandwich'), NONE);
  assert.equal(level('vanilla ice cream', 'Cream of Mushroom Soup'), NONE);
});

test('suggestions follow partial typing', () => {
  const dishes = ['Smoked Gouda Macaroni & Cheese', 'Macaroni & Cheese', 'Lemon Sumac Chicken', 'Roasted Carrots'];
  assert.deepEqual(suggest('mac', dishes), ['Macaroni & Cheese', 'Smoked Gouda Macaroni & Cheese']);
  assert.deepEqual(suggest('smoked gou', dishes), ['Smoked Gouda Macaroni & Cheese']);
  assert.deepEqual(suggest('carr', dishes), ['Roasted Carrots']);
  assert.deepEqual(suggest('   ', dishes), []);
});
