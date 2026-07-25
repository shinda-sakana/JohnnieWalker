import { fireEvent, render, screen } from "@testing-library/react"
import { expect, it } from "vitest"
import { App } from "./App"
it("switches editors and scenarios",()=>{render(<App/>);expect(screen.getByText("Completion Dev Playground")).toBeInTheDocument();fireEvent.change(screen.getByLabelText("编辑器模型"),{target:{value:"yuque"}});expect(document.querySelector(".ProseMirror.lake-engine")).not.toBeNull();fireEvent.change(screen.getByLabelText("测试场景"),{target:{value:"failure"}});expect(screen.getByText("强制请求失败并观察退避重试")).toBeInTheDocument()})
