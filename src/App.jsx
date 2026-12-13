import {
    destinationFor,
    demandCompany,
    companyProvince,
    provinceOptions,
} from "./destination.mjs";
import React, { useState, useMemo, useRef, useLayoutEffect } from "react";
import {
    inquiryRowKey,
    updateInquiryState,
    fields,
    validateData,
    suppliersFor,
    matchesPurchase,
    matchesReference,
    rowReminders,
    reminders,
    inquiry,
    safeUrl,
    hasHistoryPrice,
} from "./core.mjs";
import {
    readBook,
    sheetRows,
    exportBook,
    catalogBook,
    importCatalog,
    mapColumns,
    detectHeader,
} from "./excel.mjs";
import css from "./style.css";
import { useDiskState } from "./useDiskState.jsx";
function download(body, name, type = "application/json") {
    const u = URL.createObjectURL(new Blob([body], { type }));
    const a = document.createElement("a");
    a.href = u;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
}
const labels = {
    suppliers: "供货商",
    rules: "注意事项",
    companies: "公司省份",
};
const schemas = {
    companies: { company: "需求公司", province: "发往省份", deliveryNote: "送货事项" },
    suppliers: {
        brand: "品牌",
        aliases: "品牌别名（用 | 分隔）",
        name: "供货商名称",
        contact: "联系人",
        wechat: "微信",
        phone: "电话",
        url: "店铺网址",
        note: "备注",
    },
    rules: { brand: "品牌（空白为全部）", keyword: "品名", message: "提醒内容" },
};
export default function App() {
    const disk = useDiskState();
    const { data, rows, setData, setRows, setHistory } = disk;
    const [message, setMessage] = useState("");
    const [settings, setSettings] = useState(false);
    const [directory, setDirectory] = useState("");
    const [tab, setTab] = useState("work");
    const [selected, setSelected] = useState([]);
    const [filter, setFilter] = useState("");
    const [inquiryFilter, setInquiryFilter] = useState("all");
    const [inquiryState, setInquiryState] = useState([]);
    const [book, setBook] = useState(null);
    const [sheet, setSheet] = useState("");
    const [header, setHeader] = useState(1);
    const [mapping, setMapping] = useState({});
    const [fileName, setFileName] = useState("");
    const [sourceExcel, setSourceExcel] = useState(null);
    const [form, setForm] = useState({});
    const [edit, setEdit] = useState(null);
    const [busy, setBusy] = useState(false);
    const [manual, setManual] = useState("");
    const [historyInput, setHistoryInput] = useState("");
    const [historyQuery, setHistoryQuery] = useState("");
    const [catalogQuery, setCatalogQuery] = useState("");
    const [editorOpen, setEditorOpen] = useState(false);
    const [notesExpanded, setNotesExpanded] = useState(false);
    const [contextMenu, setContextMenu] = useState(null);
    const workTableScrollRef = useRef(null);
    const workTableScrollPosition = useRef({ top: 0, left: 0 });
    const previousTab = useRef("work");

    useLayoutEffect(() => {
        if (tab !== "work") return undefined;
        return () => {
            const scroll = workTableScrollRef.current;
            if (scroll) {
                workTableScrollPosition.current = {
                    top: scroll.scrollTop,
                    left: scroll.scrollLeft,
                };
            }
        };
    }, [tab]);

    useLayoutEffect(() => {
        const returningToWork = previousTab.current !== "work" && tab === "work";
        previousTab.current = tab;
        if (!returningToWork) return;
        const scroll = workTableScrollRef.current;
        if (!scroll) return;
        const { top, left } = workTableScrollPosition.current;
        scroll.scrollTop = top;
        scroll.scrollLeft = left;
    }, [tab]);

    function resetWorkTableScroll() {
        workTableScrollPosition.current = { top: 0, left: 0 };
        const scroll = workTableScrollRef.current;
        if (scroll) {
            scroll.scrollTop = 0;
            scroll.scrollLeft = 0;
        }
    }
    const doneIds = useMemo(() => {
        const marked = new Set(inquiryState);
        return new Set(
            rows.filter((r) => marked.has(inquiryRowKey(r))).map((r) => r.id),
        );
    }, [rows, inquiryState]);
    const chosen = rows.filter((r) => selected.includes(r.id));
    const shown = useMemo(
        () =>
            rows.filter(
                (r) =>
                    matchesPurchase(r, filter, data.suppliers) &&
                    (inquiryFilter === "all" ||
                        doneIds.has(r.id) === (inquiryFilter === "done")),
            ),
        [rows, filter, data.suppliers, doneIds, inquiryFilter],
    );
    const destination = destinationFor(chosen, data.companies);
    const text = manual || inquiry(chosen, data.companies);
    const alerts = useMemo(
        () =>
            data.rules
                .filter(
                    (rule) =>
                        !rule.brand &&
                        !String(rule.keyword || "").trim() &&
                        rows.some((r) => reminders(r, { ...data, rules: [rule] }).length),
                )
                .map((rule) => rule.message),
        [rows, data],
    );
    const generalNotes = [...new Set(alerts)];
    const catalogResults = useMemo(
        () =>
            (data[tab] || [])
                .map((r, i) => ({ r, i }))
                .filter(({ r }) => matchesReference(r, catalogQuery, data.suppliers)),
        [data[tab], catalogQuery, data.suppliers],
    );
    const act = async (fn) => {
        setBusy(true);
        try {
            await fn();
        } catch (e) {
            setMessage(e.message || String(e));
        } finally {
            setBusy(false);
        }
    };
    function changeData(key, list) {
        const next = { ...data, [key]: list };
        validateData(next);
        setData(next);
        if (key === "companies") setManual("");
    }
    function addHistoryCodes() {
        const codes = [
            ...new Set(
                historyInput
                    .split(/[\s,，、;；]+/)
                    .map((v) => v.normalize("NFKC").trim())
                    .filter(Boolean),
            ),
        ];
        if (!codes.length)
            throw Error("请先输入物料编码，支持换行、逗号或空格分隔。");
        const merged = [...new Set([...disk.history, ...codes])];
        const added = merged.length - disk.history.length;
        setHistory(merged);
        setHistoryInput("");
        setMessage(
            added
                ? `已新增 ${added} 个历史成交价物料编码，正在保存 history.json。`
                : "输入的物料编码已全部存在。",
        );
    }
    function removeHistoryCode(code) {
        setHistory(disk.history.filter((item) => item !== code));
        setMessage(`已删除历史成交价物料编码 ${code}，正在保存 history.json。`);
    }
    function serialOf(row, index) {
        const entry = (row.sourceExtra || []).find((e) =>
            /^(序号|编号|序列号)$/.test(String(e.header || "").trim()),
        );
        return entry?.value || index + 1;
    }
    function noteLabel(note) {
        return [
            note.brand && `品牌：${note.brand}`,
            note.keyword && `品名：${note.keyword}`,
            note.message,
        ]
            .filter(Boolean)
            .join("；");
    }
    function markInquiry(target, done) {
        setInquiryState((state) => updateInquiryState(state, target, done));
        setMessage(
            `已将 ${target.length} 行标记为${done ? "已询价" : "未询价"}；当前仅保存在本次工作台会话。`,
        );
        resetSelection();
    }
    function serialOf(row, index) {
        const entry = (row.sourceExtra || []).find((e) =>
            /^(序号|编号|序列号)$/.test(String(e.header || "").trim()),
        );
        return entry?.value || index + 1;
    }
    function noteLabel(note) {
        return [
            note.brand && `品牌：${note.brand}`,
            note.keyword && `品名：${note.keyword}`,
            note.message,
        ]
            .filter(Boolean)
            .join("；");
    }
    function resetSelection() {
        setSelected([]);
        setManual("");
    }
    function autoMap(b, s, h) {
        setMapping(
            Object.fromEntries(
                Object.entries(mapColumns(b.getWorksheet(s), h)),
            ),
        );
    }
    async function loadOriginal() {
        const value = await disk.openExcel();
        if (value.cancelled) return;
        const bytes = Uint8Array.from(atob(value.content), (c) => c.charCodeAt(0));
        const b = await readBook(bytes);
        setSourceExcel(value);
        setBook(b);
        setFileName(value.path);
        setSheet(b.worksheets[0].name);
        const detected = detectHeader(b.worksheets[0]);
        setHeader(detected.headerRow);
        setMapping(
            Object.fromEntries(
                Object.entries(detected.mapping),
            ),
        );
    }
    async function copy() {
        if (!chosen.length) throw Error("请先勾选要询价的行");
        await navigator.clipboard.writeText(text);
        setMessage("已复制纯文本，可粘贴发送。");
    }
    function recordForm() {
        const list = [...(data[tab] || [])];
        const record = {
            ...form,
            id:
                edit === null
                    ? crypto.randomUUID()
                    : list[edit].id || crypto.randomUUID(),
        };
        if (edit === null) list.push(record);
        else list[edit] = record;
        changeData(tab, list);
        setForm({});
        setEdit(null);
        setEditorOpen(false);
        setMessage("资料已更新，请以顶部文件保存状态为准。");
    }
    return (
        <div className="pw">
            <style>{css}</style>
            <header className="pw-head">
                <div>
                    <span className="pw-label">PROCUREMATE</span>
                    <h1>采购助手</h1>
                    <p>从一张需求表，到一条能直接发送的询价消息。</p>
                </div>
                <div className="pw-actions">
                    <button
                        onClick={() => {
                            setDirectory(disk.info?.directory || "");
                            setSettings(!settings);
                        }}
                    >
                        存储设置
                    </button>
                    <button
                        onClick={() =>
                            download(
                                JSON.stringify({ version: 1, data }, null, 2),
                                "采购助手备份.json",
                            )
                        }
                    >
                        导出备份
                    </button>
                    <label className="pw-button">
                        恢复备份
                        <input
                            disabled={!disk.ready || busy}
                            type="file"
                            accept=".json"
                            onChange={(e) =>
                                act(async () => {
                                    const f = e.target.files[0];
                                    if (!f) return;
                                    const x = JSON.parse(await f.text());
                                    validateData(x.data);
                                    if (!confirm("恢复备份将替换参考资料，是否继续？")) return;
                                    setData(x.data);
                                    setInquiryState([]);
                                    resetSelection();
                                    setMessage("备份已恢复。");
                                })
                            }
                        />
                    </label>
                </div>
            </header>
            <div className="pw-storage-status">
                <span>{disk.excelStatus}</span>
                <span>{disk.status}</span>
                {disk.info && <span>目录：{disk.info.directory}</span>}
            </div>
            {disk.error && (
                <div role="alert" className="pw-message">
                    {disk.error}
                    {disk.ready && (
                        <>
                            <button
                                disabled={busy}
                                onClick={() => act(() => disk.saveCurrent())}
                            >
                                重试保存
                            </button>
                            {disk.error.includes("其他窗口") && (
                                <button
                                    disabled={busy}
                                    onClick={() => {
                                        if (
                                            confirm(
                                                "将用当前页面的全部资料覆盖文件中的最新内容，其他窗口的修改可能丢失。确认保存？",
                                            )
                                        )
                                            act(() => disk.saveCurrent(true));
                                    }}
                                >
                                    用当前内容保存
                                </button>
                            )}
                        </>
                    )}
                    <button
                        onClick={() => {
                            if (
                                !disk.ready ||
                                confirm(
                                    "重新载入会放弃当前未保存的修改。通常可直接重试保存，无需重新载入。确定放弃修改？",
                                )
                            )
                                disk.reload();
                        }}
                    >
                        重新载入
                    </button>
                </div>
            )}
            {settings && (
                <section className="pw-import">
                    <h2>资料存储目录</h2>
                    <p>
                        仅保存供货商、注意事项和公司省份；询价状态只在当前工作台会话中保留，history.json
                        单独保存有历史成交价的物料编码。采购表只读显示；供货商等参考资料自动写入当前文件，不生成自动备份。
                    </p>
                    <label>
                        目录路径
                        <input
                            aria-label="资料存储目录"
                            value={directory}
                            onChange={(e) => setDirectory(e.target.value)}
                            placeholder="/Users/double/buyer/data/"
                        />
                    </label>
                    <p className="muted">
                        {disk.info?.file && `当前文件：${disk.info.file}`}
                    </p>
                    <div className="pw-toolbar">
                        <button
                            disabled={!disk.ready || busy}
                            onClick={() =>
                                act(async () => {
                                    await disk.changeDirectory(directory, "copy");
                                    resetSelection();
                                    setMessage(
                                        "已复制资料并切换目录。原目录文件保留，后续只更新新目录。",
                                    );
                                })
                            }
                        >
                            复制当前资料并切换
                        </button>
                        <button
                            disabled={!disk.ready || busy}
                            onClick={() =>
                                act(async () => {
                                    if (
                                        !confirm(
                                            "将读取目标目录的资料；空目录会建立空资料。当前目录的文件保持原样。是否继续？",
                                        )
                                    )
                                        return;
                                    await disk.changeDirectory(directory, "open");
                                    resetSelection();
                                    setMessage("已切换资料目录。");
                                })
                            }
                        >
                            使用目标目录资料
                        </button>
                    </div>
                    <p className="muted">
                        复制到已有采购资料的目录会停止，避免覆盖。目录设置独立于插件安装位置保存。
                    </p>
                </section>
            )}
            <fieldset className="pw-content" disabled={!disk.ready || busy}>
                <nav aria-label="工作台导航">
                    {[
                        ["work", "采购明细"],
                        ...Object.entries(labels),
                        ["history", "历史成交价"],
                    ].map(([id, label]) => (
                        <button
                            key={id}
                            className={tab === id ? "active" : ""}
                            onClick={() => {
                                setTab(id);
                                setForm({});
                                setEdit(null);
                                setCatalogQuery("");
                                setEditorOpen(false);
                            }}
                        >
                            {label}
                            {id === "history" ? (
                                <small>{disk.history.length}</small>
                            ) : (
                                data[id]?.length > 0 && <small>{data[id].length}</small>
                            )}
                        </button>
                    ))}
                </nav>
                {message && (
                    <div role="status" className="pw-message">
                        {message}
                        <button aria-label="关闭提示" onClick={() => setMessage("")}>
                            ×
                        </button>
                    </div>
                )}
                {tab === "work" ? (
                    <>
                        <div className="pw-toolbar">
                            <button className="primary" onClick={() => act(loadOriginal)}>
                                打开原 Excel
                            </button>
                            <button disabled={!selected.length} onClick={resetSelection}>
                                取消全选
                            </button>
                            <button
                                disabled={!chosen.length}
                                onClick={() => markInquiry(chosen, true)}
                            >
                                选中标为已询价
                            </button>
                            <button
                                disabled={!chosen.length}
                                onClick={() => markInquiry(chosen, false)}
                            >
                                选中标为未询价
                            </button>
                            <select
                                aria-label="筛选询价状态"
                                value={inquiryFilter}
                                onChange={(e) => {
                                    setInquiryFilter(e.target.value);
                                    resetSelection();
                                }}
                            >
                                <option value="all">全部状态</option>
                                <option value="pending">未询价</option>
                                <option value="done">已询价</option>
                            </select>
                            <input
                                aria-label="搜索采购明细"
                                placeholder="搜索品牌、别名、品名或型号"
                                value={filter}
                                onChange={(e) => setFilter(e.target.value)}
                            />
                            <button
                                disabled={!rows.length || busy}
                                onClick={() =>
                                    act(async () => {
                                        download(
                                            await exportBook(
                                                rows.map((r) => {
                                                    const ss = suppliersFor(r, data.suppliers);
                                                    return {
                                                        ...r,
                                                        supplier: ss.map((s) => s.name).join(" / "),
                                                        contact: ss
                                                            .map((s) =>
                                                                [s.contact, s.wechat, s.phone]
                                                                    .filter(Boolean)
                                                                    .join(" "),
                                                            )
                                                            .join(" / "),
                                                    };
                                                }),
                                            ),
                                            "采购明细-整理版.xlsx",
                                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                        );
                                        setMessage("已导出整理版 Excel；已生成整理版。");
                                    })
                                }
                            >
                                导出整理版
                            </button>
                        </div>
                        {contextMenu && (
                            <div
                                className="pw-context-menu"
                                style={{ left: contextMenu.x, top: contextMenu.y }}
                                onMouseLeave={() => setContextMenu(null)}
                            >
                                <button
                                    onClick={() => {
                                        markInquiry([contextMenu.row], true);
                                        setContextMenu(null);
                                    }}
                                >
                                    标为已询价
                                </button>
                                <button
                                    onClick={() => {
                                        markInquiry([contextMenu.row], false);
                                        setContextMenu(null);
                                    }}
                                >
                                    标为未询价
                                </button>
                                <button
                                    onClick={() => {
                                        resetSelection();
                                        setContextMenu(null);
                                    }}
                                >
                                    取消全选
                                </button>
                            </div>
                        )}
                        {book && (
                            <section className="pw-import">
                                <h2>确认表头与列对应关系</h2>
                                <p>
                                    {fileName} · 导入将开始新一轮询价，全部导入明细重置为未询价。
                                </p>
                                <label>
                                    工作表
                                    <select
                                        value={sheet}
                                        onChange={(e) => {
                                            setSheet(e.target.value);
                                            const found = detectHeader(
                                                book.getWorksheet(e.target.value),
                                            );
                                            setHeader(found.headerRow);
                                            setMapping(
                                                Object.fromEntries(
                                                    Object.entries(found.mapping),
                                                ),
                                            );
                                        }}
                                    >
                                        {book.worksheets.map((s) => (
                                            <option key={s.name}>{s.name}</option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    表头行
                                    <input
                                        type="number"
                                        min="1"
                                        value={header}
                                        onChange={(e) => {
                                            const h = Math.max(1, Number(e.target.value));
                                            setHeader(h);
                                            autoMap(book, sheet, h);
                                        }}
                                    />
                                </label>
                                <div className="pw-fields">
                                    {Object.entries(fields).map(([k, l]) => (
                                            <label key={k}>
                                                {l}
                                                <select
                                                    aria-label={`${l}对应列`}
                                                    value={mapping[k] || ""}
                                                    onChange={(e) =>
                                                        setMapping({ ...mapping, [k]: e.target.value })
                                                    }
                                                >
                                                    <option value="">不导入</option>
                                                    {Array.from(
                                                        {
                                                            length: Math.min(
                                                                book.getWorksheet(sheet).columnCount,
                                                                100,
                                                            ),
                                                        },
                                                        (_, i) => (
                                                            <option key={i} value={i + 1}>
                                                                {i + 1} ·{" "}
                                                                {book
                                                                    .getWorksheet(sheet)
                                                                    .getRow(header)
                                                                    .getCell(i + 1).text || "空表头"}
                                                            </option>
                                                        ),
                                                    )}
                                                </select>
                                            </label>
                                        ))}
                                </div>
                                <button
                                    className="primary"
                                    onClick={() =>
                                        act(() => {
                                            if (!mapping.brand || !mapping.model || !mapping.quantity)
                                                throw Error("请至少对应品牌、型号、数量列");
                                            if (
                                                new Set(
                                                    Object.values(mapping).filter(Boolean).map(String),
                                                ).size !== Object.values(mapping).filter(Boolean).length
                                            )
                                                throw Error("不同字段不能使用同一列");
                                            const next = sheetRows(
                                                book.getWorksheet(sheet),
                                                header,
                                                mapping,
                                            ).map((r) => ({
                                                ...r,
                                                sourceFile: fileName,
                                                hasHistoryPrice: hasHistoryPrice(r, disk.history),
                                            }));
                                            const historyCount = next.filter(
                                                (r) => r.hasHistoryPrice,
                                            ).length;
                                            if (next.length > 10000)
                                                throw Error("明细超过 10000 行，请拆分导入");
                                            if (
                                                rows.length &&
                                                !confirm(
                                                    "开始新一轮询价并替换当前明细？导入的明细将全部重置为未询价。",
                                                )
                                            )
                                                return;
                                            resetWorkTableScroll();
                                            setInquiryState([]);
                                            disk.bindExcel(sourceExcel);
                                            setRows(next);
                                            setInquiryFilter("all");
                                            setNotesExpanded(false);
                                            resetSelection();
                                            setBook(null);
                                            setMessage(
                                                `已导入 ${next.length} 行，已开始新一轮询价，全部为未询价；匹配到 ${historyCount} 个有历史成交价的物料编码。`,
                                            );
                                        })
                                    }
                                >
                                    确认导入
                                </button>
                                <button onClick={() => setBook(null)}>取消</button>
                            </section>
                        )}
                        <div className="pw-summary">
                            <span>
                                <strong>{rows.length}</strong> 行需求
                            </span>
                            <span>
                                <strong>
                                    {
                                        rows.filter((r) => suppliersFor(r, data.suppliers).length)
                                            .length
                                    }
                                </strong>{" "}
                                行有合作供货商
                            </span>
                            <span>
                                已询价 {doneIds.size} 行 · 未询价 {rows.length - doneIds.size}{" "}
                                行
                            </span>
                            <span className="pw-summary-reminder">
                                {generalNotes.length > 0 && (
                                    <button
                                        className="pw-reminder-trigger"
                                        aria-expanded={notesExpanded}
                                        onClick={() => setNotesExpanded(!notesExpanded)}
                                    >
                                        ⚠ 通用提醒 <b>{generalNotes.length}</b>
                                    </button>
                                )}
                            </span>
                            <span>已选 {chosen.length} 行</span>
                        </div>
                        <div
                            className={`pw-reminder-panel ${notesExpanded ? "is-open" : ""}`}
                            aria-label="通用注意事项"
                        >
                            {generalNotes.length
                                ? (notesExpanded ? generalNotes : generalNotes.slice(0, 1)).map(
                                    (note, i) => (
                                        <p key={i}>
                                            <span className="pw-note-number">{i + 1}</span>
                                            <span>{note}</span>
                                        </p>
                                    ),
                                )
                                : null}
                            {generalNotes.length > 1 && (
                                <button
                                    className="pw-reminder-more"
                                    onClick={() => setNotesExpanded(!notesExpanded)}
                                >
                                    {notesExpanded
                                        ? "收起"
                                        : `展开全部（${generalNotes.length} 条）`}
                                </button>
                            )}
                        </div>
                        <div className="pw-grid">
                            <section className="pw-sheet">
                                <div
                                    ref={workTableScrollRef}
                                    className="pw-table-scroll"
                                    onScroll={(e) => {
                                        workTableScrollPosition.current = {
                                            top: e.currentTarget.scrollTop,
                                            left: e.currentTarget.scrollLeft,
                                        };
                                    }}
                                >
                                    <table>
                                        <thead>
                                            <tr>
                                                <th>
                                                    <input
                                                        aria-label="选择当前筛选的全部行"
                                                        type="checkbox"
                                                        checked={
                                                            !!shown.length &&
                                                            shown.every((r) => selected.includes(r.id))
                                                        }
                                                        onChange={(e) => {
                                                            setSelected(
                                                                e.target.checked
                                                                    ? [
                                                                        ...new Set([
                                                                            ...selected,
                                                                            ...shown.map((r) => r.id),
                                                                        ]),
                                                                    ]
                                                                    : selected.filter(
                                                                        (id) => !shown.some((r) => r.id === id),
                                                                    ),
                                                            );
                                                            setManual("");
                                                        }}
                                                    />
                                                </th>
                                                <th>序号</th>
                                                <th>品牌 / 品名</th>
                                                <th>型号</th>
                                                <th>数量</th>
                                                <th>供货商 / 联系方式</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shown.map((r, index) => {
                                                const ss = suppliersFor(r, data.suppliers),
                                                    notes = rowReminders(r, data);
                                                return (
                                                    <tr
                                                        key={r.id}
                                                        onContextMenu={(e) => {
                                                            e.preventDefault();
                                                            setContextMenu({
                                                                x: e.clientX,
                                                                y: e.clientY,
                                                                row: r,
                                                            });
                                                        }}
                                                        className={[
                                                            ss.length ? "partner" : "",
                                                            doneIds.has(r.id) ? "pw-inquired" : "",
                                                        ]
                                                            .filter(Boolean)
                                                            .join(" ")}
                                                    >
                                                        <td>
                                                            <input
                                                                aria-label={`选择 ${r.model}`}
                                                                type="checkbox"
                                                                checked={selected.includes(r.id)}
                                                                onChange={(e) => {
                                                                    setSelected(
                                                                        e.target.checked
                                                                            ? [...selected, r.id]
                                                                            : selected.filter((id) => id !== r.id),
                                                                    );
                                                                    setManual("");
                                                                }}
                                                            />
                                                        </td>
                                                        <td className="mono pw-serial">
                                                            {serialOf(r, index)}
                                                            {notes.map((note, i) => (
                                                                <span
                                                                    className="pw-note-icon"
                                                                    key={i}
                                                                    data-tooltip={noteLabel(note)}
                                                                    aria-label={noteLabel(note)}
                                                                >
                                                                    !
                                                                </span>
                                                            ))}
                                                            {hasHistoryPrice(r, disk.history) && (
                                                                <span
                                                                    className="pw-history-badge"
                                                                    title="已有历史成交价"
                                                                    aria-label="已有历史成交价"
                                                                >
                                                                    历史价
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td>
                                                            <b>{r.brand || "未填写品牌"}</b>
                                                            <small>{r.name}</small>
                                                            {r.note && <small>{r.note}</small>}
                                                        </td>
                                                        <td className="mono">{r.model || "未填写型号"}</td>
                                                        <td>
                                                            {r.quantity} {r.unit}
                                                        </td>
                                                        <td>
                                                            {ss.length ? (
                                                                ss.map((s, i) => (
                                                                    <div key={i}>
                                                                        <b>
                                                                            {s.name || s.contact || "已记录联系方式"}
                                                                        </b>
                                                                        {safeUrl(s.url) && (
                                                                            <a
                                                                                href={safeUrl(s.url)}
                                                                                target="_blank"
                                                                                rel="noreferrer"
                                                                            >
                                                                                打开店铺 ↗
                                                                            </a>
                                                                        )}
                                                                        {s.note && <small>{s.note}</small>}
                                                                        <small>
                                                                            {[
                                                                                s.contact,
                                                                                s.wechat && `微信 ${s.wechat}`,
                                                                                s.phone,
                                                                            ]
                                                                                .filter(Boolean)
                                                                                .join(" · ") || "尚未填写联系方式"}
                                                                        </small>
                                                                    </div>
                                                                ))
                                                            ) : (
                                                                <span className="muted">待寻找渠道</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                                {!!rows.length && !shown.length && (
                                    <p className="pw-empty">没有符合当前搜索和询价状态的明细。</p>
                                )}
                                {!rows.length && (
                                    <div className="pw-empty">
                                        <span>▤</span>
                                        <h2>先打开一张采购需求表</h2>
                                        <p>
                                            支持 .xls / .xlsx；可选择工作表和表头行。
                                            <br />
                                            合作供货商标绿，报价条件逐行核对。
                                        </p>
                                    </div>
                                )}
                            </section>
                            <aside>
                                <div className="pw-ticket">
                                    <span className="pw-label">询价单 · 纯文本</span>
                                    <h2>选好明细，直接复制</h2>
                                    <p className="muted">
                                        {destination.error ||
                                            (destination.province
                                                ? `发往：${destination.province}（根据公司配置或名称识别）`
                                                : "选中明细后，根据需求公司识别发往省份。")}
                                    </p>
                                    <button
                                        onClick={() => {
                                            const company = chosen
                                                .map(demandCompany)
                                                .find((c) => c && !companyProvince(c, data.companies));
                                            setTab("companies");
                                            setCatalogQuery("");
                                            setForm(company ? { company } : {});
                                            setEdit(null);
                                            setEditorOpen(!!company);
                                        }}
                                    >
                                        配置公司省份
                                    </button>
                                    <textarea
                                        aria-label="询价文本"
                                        rows={13}
                                        value={chosen.length ? text : ""}
                                        placeholder="勾选左侧明细后，询价文本会出现在这里。只包含产品需求，不包含采购底价。"
                                        onChange={(e) => setManual(e.target.value)}
                                    />
                                    <button
                                        className="primary"
                                        disabled={!chosen.length || busy}
                                        onClick={() => act(copy)}
                                    >
                                        复制询价文本
                                    </button>
                                    <p className="muted">
                                        复制后自行粘贴至微信或电商客服。可编辑文字；调整选中行后重新生成。
                                    </p>
                                </div>
                            </aside>
                        </div>
                    </>
                ) : tab === "history" ? (
                    <section className="pw-records pw-history-manager">
                        <div className="pw-toolbar">
                            <h2>历史成交价物料编码</h2>
                            <span className="muted">当前共 {disk.history.length} 个编码</span>
                        </div>
                        <p className="muted">
                            添加曾经成交过的物料编码。支持一次粘贴多个编码，用换行、空格、逗号或分号分隔，保存后写入当前资料目录的
                            history.json。
                        </p>
                        <textarea
                            aria-label="批量添加历史成交价物料编码"
                            rows={6}
                            value={historyInput}
                            onChange={(e) => setHistoryInput(e.target.value)}
                            placeholder="例如：\n4020006998\n4100169304\n或用逗号分隔多个编码"
                        ></textarea>
                        <div className="pw-toolbar">
                            <button className="primary" onClick={() => act(addHistoryCodes)}>
                                批量添加并保存
                            </button>
                            <button onClick={() => setHistoryInput("")}>清空输入</button>
                        </div>
                        <label className="pw-history-search">
                            搜索物料编码
                            <input
                                aria-label="搜索历史成交价物料编码"
                                value={historyQuery}
                                onChange={(e) => setHistoryQuery(e.target.value)}
                                placeholder="输入完整或部分物料编码"
                            />
                        </label>
                        {historyQuery.trim() ? (
                            <div className="pw-history-codes">
                                {disk.history
                                    .filter((code) =>
                                        code
                                            .toLowerCase()
                                            .includes(historyQuery.trim().toLowerCase()),
                                    )
                                    .map((code) => (
                                        <div className="pw-history-code" key={code}>
                                            <span>{code}</span>
                                            <button onClick={() => removeHistoryCode(code)}>
                                                删除
                                            </button>
                                        </div>
                                    ))}
                                {!disk.history.some((code) =>
                                    code
                                        .toLowerCase()
                                        .includes(historyQuery.trim().toLowerCase()),
                                ) && <p className="pw-empty">没有匹配的物料编码。</p>}
                            </div>
                        ) : (
                            <p className="muted">请输入关键词后查看匹配的物料编码。</p>
                        )}
                    </section>
                ) : (
                    <section className="pw-records">
                        {tab === "companies" && (
                            <p className="muted">
                                填写需求公司的完整名称并选择发往省份。配置优先于名称识别，请按实际收货省份填写；同一公司只能配置一个省份。
                            </p>
                        )}
                        <div className="pw-toolbar">
                            <button
                                onClick={() => {
                                    setForm({});
                                    setEdit(null);
                                    setEditorOpen(true);
                                }}
                            >
                                新增{labels[tab]}
                            </button>
                            <h2>{labels[tab]}资料</h2>
                            <button
                                onClick={() =>
                                    act(async () =>
                                        download(
                                            await catalogBook(schemas[tab]),
                                            `${labels[tab]}模板.xlsx`,
                                        ),
                                    )
                                }
                            >
                                下载 Excel 模板
                            </button>
                            <label className="pw-button">
                                导入 Excel / JSON
                                <input
                                    type="file"
                                    accept=".json,.xls,.xlsx"
                                    onChange={(e) =>
                                        act(async () => {
                                            const f = e.target.files[0];
                                            if (!f) return;
                                            if (f.size > 20 * 1024 * 1024)
                                                throw Error("文件超过 20 MB");
                                            const list = /\.xlsx?$/i.test(f.name)
                                                ? await importCatalog(
                                                    await f.arrayBuffer(),
                                                    schemas[tab],
                                                )
                                                : JSON.parse(await f.text());
                                            validateData({ ...data, [tab]: list });
                                            if (!confirm(`用导入文件替换全部${labels[tab]}资料？`))
                                                return;
                                            changeData(tab, list);
                                            setMessage(
                                                `已导入 ${list.length} 条${labels[tab]}资料。${tab === "suppliers" ? "仅填品牌的记录不会标为已有供货商。" : ""}`,
                                            );
                                        })
                                    }
                                />
                            </label>
                            <button
                                onClick={() =>
                                    download(
                                        JSON.stringify(data[tab] || [], null, 2),
                                        `${tab}.json`,
                                    )
                                }
                            >
                                导出资料
                            </button>
                        </div>
                        <div className="pw-catalog-search">
                            <input
                                aria-label={`搜索${labels[tab]}`}
                                placeholder={
                                    tab === "suppliers"
                                        ? "搜索品牌、别名、联系人、微信或电话"
                                        : tab === "companies"
                                            ? "搜索公司名称或省份"
                                            : "搜索品牌、别名或提醒内容"
                                }
                                value={catalogQuery}
                                onChange={(e) => setCatalogQuery(e.target.value)}
                            />
                            <button onClick={() => setCatalogQuery("")}>清空搜索</button>
                            <span>
                                找到 {catalogResults.length} / {(data[tab] || []).length} 条
                            </span>
                        </div>
                        {editorOpen && (
                            <div className="pw-editor-backdrop">
                                <div
                                    className="pw-editor"
                                    role="dialog"
                                    aria-modal="true"
                                    aria-label={`${edit === null ? "新增" : "编辑"}${labels[tab]}`}
                                >
                                    <h2>
                                        {edit === null ? "新增" : "编辑"}
                                        {labels[tab]}
                                    </h2>
                                    <form
                                        onSubmit={(e) => {
                                            e.preventDefault();
                                            act(recordForm);
                                        }}
                                    >
                                        <div className="pw-fields">
                                            {Object.entries(schemas[tab]).map(([k, l]) => (
                                                <label key={k}>
                                                    {l}
                                                    {tab === "companies" && k === "province" ? (
                                                        <select
                                                            aria-label={l}
                                                            required
                                                            value={form[k] || ""}
                                                            onChange={(e) =>
                                                                setForm({ ...form, [k]: e.target.value })
                                                            }
                                                        >
                                                            <option value="">请选择省份</option>
                                                            {provinceOptions.map((p) => (
                                                                <option key={p}>{p}</option>
                                                            ))}
                                                        </select>
                                                    ) : (
                                                        <input
                                                            required={tab === "companies" && k === "company"}
                                                            value={form[k] ?? ""}
                                                            onChange={(e) =>
                                                                setForm({ ...form, [k]: e.target.value })
                                                            }
                                                        />
                                                    )}
                                                </label>
                                            ))}
                                        </div>
                                        <button className="primary">
                                            {edit === null ? "添加资料" : "保存修改"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setEdit(null);
                                                setForm({});
                                                setEditorOpen(false);
                                            }}
                                        >
                                            取消编辑
                                        </button>
                                    </form>
                                </div>
                            </div>
                        )}
                        <div className="pw-catalog-list">
                            {catalogResults.map(({ r, i }) => (
                                <article key={r.id || i}>
                                    <div className="pw-fields">
                                        {Object.entries(schemas[tab])
                                            .filter(([k]) => r[k])
                                            .map(([k, l]) => (
                                                <div key={k}>
                                                    <small>{l}</small>
                                                    <span>
                                                        {k === "url" && safeUrl(r[k]) ? (
                                                            <a
                                                                href={safeUrl(r[k])}
                                                                target="_blank"
                                                                rel="noreferrer"
                                                            >
                                                                打开店铺 ↗
                                                            </a>
                                                        ) : (
                                                            r[k]
                                                        )}
                                                    </span>
                                                </div>
                                            ))}
                                    </div>
                                    <button
                                        onClick={() => {
                                            setForm(r);
                                            setEdit(i);
                                            setEditorOpen(true);
                                        }}
                                    >
                                        编辑
                                    </button>
                                    <button
                                        onClick={() => {
                                            if (confirm("删除这条资料？")) {
                                                changeData(
                                                    tab,
                                                    data[tab].filter((_, n) => n !== i),
                                                );
                                                setEdit(null);
                                                setForm({});
                                            }
                                        }}
                                    >
                                        删除
                                    </button>
                                </article>
                            ))}
                            {!catalogResults.length && (
                                <p className="pw-empty">
                                    {catalogQuery
                                        ? "没有匹配结果，请调整搜索词。"
                                        : "尚无资料，可新增或导入。"}
                                </p>
                            )}
                        </div>
                    </section>
                )}
            </fieldset>
            <footer>
                采购表只读，不修改原文件；供货商、注意事项与公司省份写入所选目录的
                procurement-workbench.json，询价状态仅保留在当前会话，不生成自动备份。整理版保留映射字段及有表头的其他原始列，不保留原表样式、公式和其他工作表。
            </footer>
        </div>
    );
}
