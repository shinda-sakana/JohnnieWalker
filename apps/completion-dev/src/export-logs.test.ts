import { expect, it } from "vitest"
import { serializeEntries } from "./export-logs"
it("serializes diagnostics as readable JSON", () => expect(serializeEntries([{sequence:1,timestamp:2,source:"extension",category:"request",name:"start",data:{}}])).toContain('"sequence": 1'))
