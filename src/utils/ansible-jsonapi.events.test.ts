// Copyright (c) 2026 VH & Co BV. Licensed under the Apache License, Version 2.0. See LICENSE for details.

import { describe, expect, it } from 'vitest';
import { getAnsibleJobEventFromJsonApi, parseJobEvents } from './ansible-jsonapi';
import type { JsonApiResource } from './jsonapi';

const page = (eventData: string) => `{"data":[{"id":"1","type":"ansible-job-events","attributes":{"counter":7,"event-data":${eventData}}}]}`;
const eventOf = (text: string) => getAnsibleJobEventFromJsonApi((parseJobEvents(text) as { data: JsonApiResource[] }).data[0]);

describe('parseJobEvents', () => {
  it('keeps the digits of an integer that a JavaScript number would round', () => {
    const event = eventOf(page('{"hosts":{"web":{"account":1234567890123456789,"list":[-9007199254740993],"rc":0}}}'));
    expect(event.event_data).toEqual({ hosts: { web: { account: '1234567890123456789', list: ['-9007199254740993'], rc: 0 } } });
    expect(event.counter).toBe(7);
  });

  it('leaves every other number and text as it is', () => {
    const data = '{"a":9007199254740991,"b":0.1234567890123456,"c":1.0,"d":1e+300,"e":"1234567890123456789","f":1700000000.123456}';
    expect(eventOf(page(data)).event_data).toEqual(JSON.parse(data));
  });
});
