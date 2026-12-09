import assert from 'node:assert/strict';
import {test} from 'node:test';
import {destinations, diceFace, playableDestination} from '../components/travel/catalog.ts';

// What the server seed still holds while the frontend has replaced two of its scenes.
const serverCatalog = [
  {slug: 'bangkok', sceneKey: 'bangkok'},
  {slug: 'quy-nhon', sceneKey: 'quy-nhon'},
  {slug: 'japan-onsen', sceneKey: 'japan-onsen'},
  {slug: 'alps-train', sceneKey: 'alps-train'},
  {slug: 'hong-kong-park', sceneKey: 'hong-kong-park'},
  {slug: 'china-teahouse', sceneKey: 'china-teahouse'},
];

test('places the server still lists but this build removed are not playable', () => {
  for (const place of serverCatalog.filter(item => ['alps-train', 'china-teahouse'].includes(item.slug))) {
    assert.equal(playableDestination(place), undefined);
    assert.equal(playableDestination(place, serverCatalog), undefined);
  }
  assert.equal(playableDestination(undefined), undefined);
});

test('a place is playable only with a local scene and, for travel, server access', () => {
  assert.equal(playableDestination({slug: 'quy-nhon', sceneKey: 'quy-nhon'}, serverCatalog)?.sceneKey, 'quy-nhon');
  // Santorini has a scene here but the server catalog does not grant it yet.
  assert.equal(playableDestination({slug: 'greek-island', sceneKey: 'greek-island'}, serverCatalog), undefined);
  assert.equal(playableDestination({slug: 'greek-island', sceneKey: 'greek-island'})?.slug, 'greek-island');
  // The same slug mapped to a scene key this build does not render is refused.
  assert.equal(playableDestination({slug: 'bangkok', sceneKey: 'bangkok-v2'}, serverCatalog), undefined);
  // The response may omit sceneKey; the local mapping is used.
  assert.equal(playableDestination({slug: 'bangkok'}, serverCatalog)?.sceneKey, 'bangkok');
});

test('a place the server lists as not accessible to this user is not playable', () => {
  const guestCatalog = [
    {slug: 'bangkok', accessible: false},
    {slug: 'quy-nhon', accessible: true},
    {slug: 'stay-home', accessible: true},
  ];
  assert.equal(playableDestination({slug: 'bangkok', sceneKey: 'bangkok'}, guestCatalog), undefined);
  assert.equal(playableDestination({slug: 'quy-nhon', sceneKey: 'quy-nhon'}, guestCatalog)?.slug, 'quy-nhon');
});

test('the cancelled-flight room opens even when the server catalog leaves it out', () => {
  assert.equal(playableDestination({slug: 'stay-home', sceneKey: 'stay-home'}, serverCatalog)?.slug, 'stay-home');
  assert.equal(playableDestination({slug: 'stay-home', sceneKey: 'stay-home'}, [])?.slug, 'stay-home');
});

test('die faces follow the catalog order agreed with the server seed', () => {
  assert.deepEqual(
    destinations.filter(place => place.slug !== 'stay-home').map(place => [place.slug, diceFace(place.slug)]),
    [['bangkok', 1], ['quy-nhon', 2], ['japan-onsen', 3], ['greek-island', 4], ['hong-kong-park', 5], ['morocco-desert', 6]],
  );
  assert.equal(diceFace('stay-home'), null);
  assert.equal(diceFace('alps-train'), null);
});
