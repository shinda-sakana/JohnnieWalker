import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { createDiagnosticStore } from "../diagnostics"
import { DiagnosticConsole } from "./DiagnosticConsole"
it("filters and clears logs", () => { const store=createDiagnosticStore(); store.append("extension","request","request-start",{}); store.append("playground","dom","focus",{}); render(<DiagnosticConsole store={store}/>); fireEvent.change(screen.getByPlaceholderText("搜索日志"),{target:{value:"focus"}}); expect(screen.queryByText("request-start")).toBeNull(); fireEvent.click(screen.getByText("清空")); expect(store.snapshot()).toHaveLength(0) })
