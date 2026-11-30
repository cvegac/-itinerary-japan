// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import DayDetail from "@/components/DayDetail";
import { makeDay, makeSharedApi } from "./fixtures";
import type { Expense } from "@/lib/expenses";

afterEach(cleanup);

const day = makeDay("2026-11-02", "Lun", {
  label: "Excursión a Nikko",
  budget: "$110",
  transport: [
    { mode: "tren", line: "Tobu Nikko Line", from: "Asakusa", to: "Tobu-Nikko", duration: "~2h", cost: { amount: 3000, currency: "JPY", included: "el NIKKO PASS", detail: "2 días" } },
  ],
  pois: [
    { name: "Santuario Toshogu", coords: [36.758, 139.599] },
    { name: "Cena en Asakusa", coords: [35.71, 139.79], night: true },
  ],
  activitiesDay: ["Puente Shinkyo", { text: "Santuario Toshogu", price: { amount: 1600, currency: "JPY", approx: true } }],
  activitiesNight: ["Paseo por el río"],
});

describe("DayDetail", () => {
  it("muestra el título y el presupuesto, sin repetir la fecha (ya está en la tira de días)", () => {
    render(<DayDetail day={day} />);
    expect(screen.getByRole("heading", { name: "Excursión a Nikko" })).toBeTruthy();
    expect(screen.queryByText(/lunes,? 2 de noviembre/i)).toBeNull();
    expect(screen.queryByText("Día 2")).toBeNull();
    expect(screen.getByText("$110")).toBeTruthy();
  });

  it("lista los lugares con su letra y su ícono, y avisa cuál se tocó", async () => {
    const onFocusPoi = vi.fn();
    render(<DayDetail day={day} onFocusPoi={onFocusPoi} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    expect(within(places).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringContaining("⛩️ASantuario Toshogu"),
      expect.stringContaining("📍BCena en Asakusa"),
    ]);
    await userEvent.click(within(places).getByRole("button", { name: /Cena en Asakusa/ }));
    expect(onFocusPoi).toHaveBeenCalledWith(1);
  });

  it("cada lugar lleva un solo globito como el del mapa: el ícono con su letra en la esquina", () => {
    render(<DayDetail day={day} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    const [toshogu] = within(places).getAllByRole("button", { name: /Toshogu/ });
    const marker = toshogu.querySelector("[data-poi-marker]")!;
    expect(marker.querySelector("[data-icon]")?.textContent).toBe("⛩️");
    expect(marker.querySelector("[data-letter]")?.textContent).toBe("A");
  });

  it("solo marca los lugares de noche: los de día no llevan solcito", () => {
    render(<DayDetail day={day} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    const [toshogu, cena] = within(places).getAllByRole("button", { name: /Toshogu|Cena/ });
    expect(within(toshogu).queryByLabelText("De día")).toBeNull();
    expect(within(cena).getByLabelText("De noche")).toBeTruthy();
  });

  it("muestra el horario de cada lugar que tiene uno, para no llegar cerrado", () => {
    const withHours = makeDay("2026-11-02", "Lun", {
      pois: [
        { name: "Santuario Toshogu", coords: [36.758, 139.599], hours: "9:00–16:00 (última entrada 15:30)" },
        { name: "Cena en Asakusa", coords: [35.71, 139.79], night: true },
      ],
    });
    render(<DayDetail day={withHours} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    const [toshogu, cena] = within(places).getAllByRole("button", { name: /Toshogu|Cena/ });
    expect(within(toshogu).getByLabelText("Horario").textContent).toBe("9:00–16:00 (última entrada 15:30)");
    expect(within(cena).queryByLabelText("Horario")).toBeNull();
  });

  it("explica qué es cada lugar que tiene descripción, para reconocerlo caminando", () => {
    const withAbout = makeDay("2026-11-02", "Lun", {
      pois: [
        { name: "Golden Gai", coords: [35.694, 139.705], about: "Seis callejones con 200 bares diminutos" },
        { name: "Cena en Asakusa", coords: [35.71, 139.79] },
      ],
    });
    render(<DayDetail day={withAbout} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    const [gai, cena] = within(places).getAllByRole("button", { name: /Golden|Cena/ });
    expect(within(gai).getByLabelText("Qué es").textContent).toBe("Seis callejones con 200 bares diminutos");
    expect(within(cena).queryByLabelText("Qué es")).toBeNull();
  });

  it("en un día de traslado muestra dónde amanecés y dónde dormís", () => {
    const yesterday = makeDay("2026-11-01", "Dom", { accommodation: "Tokyo Ueno New Izu Hotel", zona: "Ueno" });
    render(<DayDetail day={day} morningLodging={yesterday} />);
    expect(screen.getByText("Amanecés en")).toBeTruthy();
    expect(screen.getByText("Tokyo Ueno New Izu Hotel")).toBeTruthy();
    expect(screen.getByText("Dormís en")).toBeTruthy();
  });

  it("muestra a qué hora sale y se pone el sol donde está el plan del día", () => {
    render(<DayDetail day={day} />);
    expect(screen.getByLabelText("Amanecer").textContent).toMatch(/^\d:\d{2}$/);
    expect(screen.getByLabelText("Atardecer").textContent).toMatch(/^1\d:\d{2}$/);
  });

  it("en un día de vuelo fuera de Japón no muestra el sol (las horas son de Japón)", () => {
    const flight = makeDay("2026-10-30", "Vie", { accommodation: "---", isTransit: true, enRoute: true, accommodationCoords: [4.7, -74.15] });
    render(<DayDetail day={flight} />);
    expect(screen.queryByLabelText("Amanecer")).toBeNull();
  });

  it("con conexión y si el día está cerca, muestra el pronóstico", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-10-25T10:00:00"));
    const fetchMock = vi.fn(async () => ({
      json: async () => ({
        daily: { time: ["2026-11-02"], weather_code: [63], temperature_2m_max: [16.6], temperature_2m_min: [9.2], precipitation_probability_max: [70] },
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(<DayDetail day={day} />);
    const chip = await screen.findByLabelText("Pronóstico: Lluvia");
    expect(chip.textContent).toContain("9–17 °C");
    expect(chip.textContent).toContain("70 %");
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("si el día está lejos no pide el pronóstico", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-01T10:00:00"));
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<DayDetail day={day} />);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("en los días de sendero avisa a qué hora oscurece", () => {
    render(<DayDetail day={{ ...day, hike: true }} />);
    expect(screen.getByText(/Oscurece a las 1\d:\d{2}/)).toBeTruthy();
  });

  it("en los días de sendero avisa que Google Maps manda por la ruta y no por el sendero", () => {
    render(<DayDetail day={{ ...day, hike: true }} />);
    expect(screen.getByText(/Google Maps no conoce los senderos/)).toBeTruthy();
    cleanup();
    render(<DayDetail day={day} />);
    expect(screen.queryByText(/Google Maps no conoce los senderos/)).toBeNull();
  });

  it("muestra los relatos de gente que hizo el sendero hace poco, como links", () => {
    const reports = [{ label: "YAMAP: Kurama → Kibune (oct 2026)", url: "https://yamap.com/activities/1" }];
    render(<DayDetail day={{ ...day, trailReports: reports }} />);
    const list = screen.getByRole("list", { name: "Gente que fue hace poco" });
    const link = within(list).getByRole("link", { name: /Kurama → Kibune \(oct 2026\)/ });
    expect(link.getAttribute("href")).toBe("https://yamap.com/activities/1");
    cleanup();
    render(<DayDetail day={day} />);
    expect(screen.queryByRole("list", { name: "Gente que fue hace poco" })).toBeNull();
  });

  describe("gastos del día", () => {
    const expenses: Expense[] = [
      { id: "e1", date: "2026-11-02", amount: 1650, currency: "JPY", method: "cash", note: "Toshogu", createdAt: 1 },
      { id: "e2", date: "2026-11-02", amount: 2, currency: "USD", method: "card", note: "Café", createdAt: 2 },
    ];

    it("lista lo gastado en su moneda y lo compara con el presupuesto", () => {
      render(<DayDetail day={day} expenses={expenses} onAddExpense={vi.fn()} onRemoveExpense={vi.fn()} />);
      const section = screen.getByRole("region", { name: "Gastos del día" });
      expect(within(section).getByText("¥1,650")).toBeTruthy();
      expect(within(section).getByText("US$2")).toBeTruthy();
      // ¥1,650 = $11 + $2
      expect(within(section).getByText(/Gastaste ≈US\$13 de \$110/)).toBeTruthy();
    });

    it("registra un gasto de ese día desde el modal", async () => {
      const onAdd = vi.fn();
      render(<DayDetail day={day} expenses={[]} onAddExpense={onAdd} onRemoveExpense={vi.fn()} />);
      await userEvent.click(screen.getByRole("button", { name: "Registrar" }));
      await userEvent.type(screen.getByLabelText("Monto"), "2500");
      await userEvent.type(screen.getByLabelText("En qué"), "Bici");
      await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
      expect(onAdd).toHaveBeenCalledWith({ date: "2026-11-02", amount: 2500, currency: "JPY", method: "cash", category: "comida", note: "Bici" });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("tocar un gasto lo abre para editarlo", async () => {
      const onUpdate = vi.fn();
      render(
        <DayDetail day={day} expenses={expenses} onAddExpense={vi.fn()} onRemoveExpense={vi.fn()} onUpdateExpense={onUpdate} />
      );
      await userEvent.click(screen.getByRole("button", { name: "Editar gasto Toshogu" }));
      await userEvent.selectOptions(screen.getByLabelText("Tipo de gasto"), "entradas");
      await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
      expect(onUpdate).toHaveBeenCalledWith("e1", expect.objectContaining({ amount: 1650, category: "entradas" }));
    });

    it("un hospedaje pagado el día anterior muestra la parte de esta noche", () => {
      const paid: Expense = { id: "h", date: "2026-11-01", amount: 17000, currency: "JPY", method: "card", category: "hospedaje", nights: ["2026-11-01", "2026-11-02"], note: "New Izu", createdAt: 1, perUsd: 157 };
      render(<DayDetail day={day} expenses={[paid]} onAddExpense={vi.fn()} onRemoveExpense={vi.fn()} />);
      const section = screen.getByRole("region", { name: "Gastos del día" });
      expect(within(section).getByText("¥8,500")).toBeTruthy();
      expect(within(section).getByText("noche 2 de 2")).toBeTruthy();
      expect(within(section).getByText(/Gastaste ≈US\$54/)).toBeTruthy();
    });

    it("quita un gasto", async () => {
      const onRemove = vi.fn();
      render(<DayDetail day={day} expenses={expenses} onAddExpense={vi.fn()} onRemoveExpense={onRemove} />);
      await userEvent.click(screen.getByRole("button", { name: "Quitar gasto Toshogu" }));
      expect(onRemove).toHaveBeenCalledWith("e1");
    });
  });

  it("tiene la tarjeta para mostrar al taxista, con el teléfono para llamar", () => {
    const withJa = {
      ...day,
      lodgingJa: { name: "東京上野NEW伊豆ホテル", address: "東京都台東区東上野3-13-1", phone: "+81 3-3831-8666" },
    };
    render(<DayDetail day={withJa} />);
    const card = screen.getByRole("region", { name: "Mostrar al taxista" });
    expect(within(card).getByText("東京上野NEW伊豆ホテル")).toBeTruthy();
    expect(within(card).getByText("東京都台東区東上野3-13-1")).toBeTruthy();
    expect(within(card).getByRole("link", { name: /3831-8666/ }).getAttribute("href")).toBe("tel:+81338318666");
  });

  it("el día que llegás a un hospedaje avisa el horario de check-in, y el de check-out del anterior", () => {
    const arriving = { ...day, accommodation: "KUMANO家-OHGi-", checkIn: "15:00–19:00" };
    const yesterday = makeDay("2026-11-01", "Dom", { accommodation: "Tsukasa House", checkOut: "6:00–9:00" });
    render(<DayDetail day={arriving} morningLodging={yesterday} />);
    const alert = screen.getByRole("note", { name: "Horarios de hoy" });
    expect(alert.textContent).toContain("Check-out de Tsukasa House: 6:00–9:00");
    expect(alert.textContent).toContain("Check-in en KUMANO家-OHGi-: 15:00–19:00");
  });

  it("avisa a qué hora levantarse y salir, y por qué", () => {
    const early = { ...day, morning: { wake: "5:30", leave: "6:15", why: "para el bus de las 8:30" } };
    render(<DayDetail day={early} />);
    const alert = screen.getByRole("note", { name: "Horarios de hoy" });
    expect(alert.textContent).toContain("Levantate 5:30 · salí 6:15");
    expect(alert.textContent).toContain("para el bus de las 8:30");
  });

  it("si seguís en la misma cama no avisa horarios", () => {
    render(<DayDetail day={{ ...day, checkIn: "15:00–19:00" }} />);
    expect(screen.queryByRole("note", { name: "Horarios de hoy" })).toBeNull();
  });

  it("si seguís en la misma cama no repite dónde amanecés", () => {
    render(<DayDetail day={day} />);
    expect(screen.queryByText("Amanecés en")).toBeNull();
  });

  it("muestra con qué tarjeta o pase se paga cada tramo del día", () => {
    const paid = makeDay("2026-11-02", "Lun", {
      transport: [
        { mode: "metro", line: "Ginza Line", from: "Inaricho", to: "Asakusa", pay: ["suica"] },
        { mode: "tren", line: "Tobu Nikko Line", from: "Asakusa", to: "Tobu-Nikko", pay: ["NIKKO PASS"] },
      ],
    });
    render(<DayDetail day={paid} />);
    const cards = screen.getByRole("list", { name: "Tarjetas del día" });
    const rows = within(cards).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual([expect.stringContaining("Suica / PASMO"), expect.stringContaining("NIKKO PASS")]);
    expect(rows[0]).toContain("Ginza Line");
    expect(rows[1]).toContain("Tobu Nikko Line");
  });

  it("no muestra las tarjetas si ningún tramo dice cómo se paga", () => {
    render(<DayDetail day={day} />);
    expect(screen.queryByRole("list", { name: "Tarjetas del día" })).toBeNull();
  });

  it("no muestra la sección Cómo moverse (con Google Maps alcanza), sí las actividades", () => {
    render(<DayDetail day={day} />);
    expect(screen.queryByRole("heading", { name: "Cómo moverse" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Tramos de transporte" })).toBeNull();
    expect(screen.getByText("Puente Shinkyo")).toBeTruthy();
    expect(screen.getByText("Paseo por el río")).toBeTruthy();
  });

  it("muestra las entradas a partir de los datos", () => {
    render(<DayDetail day={day} />);
    const deDia = screen.getByRole("heading", { name: "De día" }).closest("section")!;
    const toshogu = within(deDia).getByText("Santuario Toshogu").closest("li")!;
    expect(within(toshogu).getByText("~¥1,600")).toBeTruthy();
  });
});

describe("DayDetail: notas compartidas", () => {
  const shared = (extra: Partial<import("@/lib/use-shared-notes").SharedNotesApi> = {}) => makeSharedApi(extra);
  const note = (id: string, extra: object = {}) => ({ id, day: "2026-11-02", text: `Texto ${id}`, author: "karla", createdAt: 1, ...extra });
  const section = () => screen.getByRole("region", { name: "Notas del día" });

  const openNote = async () => {
    await userEvent.click(within(section()).getByRole("button", { name: "Agregar nota" }));
    return screen.getByRole("dialog", { name: "Nueva nota" });
  };

  it("sin sesión, el botón de nota invita a entrar", async () => {
    const api = shared({ status: "signed-out", me: null, trip: null });
    render(<DayDetail day={day} shared={api} />);
    const dialog = await openNote();
    await userEvent.click(within(dialog).getByRole("button", { name: /Iniciar sesión/ }));
    expect(api.signIn).toHaveBeenCalled();
  });

  it("muestra las notas del día con quién las escribió", () => {
    render(<DayDetail day={day} shared={shared({ notes: [note("a"), note("b", { author: "cris" }), note("otro", { day: "2026-11-05" })] })} />);
    const list = within(section()).getByRole("list", { name: "Notas" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Karla.*Texto a/),
      expect.stringMatching(/Vos.*Texto b/),
    ]);
  });

  it("el formulario no ocupa lugar: aparece en una ventana al tocar Nota", () => {
    render(<DayDetail day={day} shared={shared()} />);
    expect(screen.queryByRole("textbox", { name: "Nueva nota" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Nota para/ })).toBeNull();
  });

  it("agrega una nota para todo el día y cierra la ventana", async () => {
    const api = shared();
    render(<DayDetail day={day} shared={api} />);
    const dialog = await openNote();
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Nueva nota" }), "Llevar abrigo");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(api.add).toHaveBeenCalledWith("2026-11-02", "Llevar abrigo", undefined);
    expect(screen.queryByRole("dialog", { name: "Nueva nota" })).toBeNull();
  });

  it("en el selector se elige un lugar: la nota queda para él y se ve debajo de él", async () => {
    const api = shared({ notes: [note("l", { place: "Santuario Toshogu", text: "Ir temprano" })] });
    render(<DayDetail day={day} shared={api} />);
    const places = screen.getByRole("list", { name: "Lugares del día" });
    expect(within(places).getByText("Ir temprano")).toBeTruthy();
    expect(within(section()).queryByText("Ir temprano")).toBeNull();

    const dialog = await openNote();
    await userEvent.selectOptions(within(dialog).getByRole("combobox", { name: "Sobre qué" }), "Santuario Toshogu");
    await userEvent.type(within(dialog).getByRole("textbox", { name: "Nueva nota" }), "Hay fila");
    await userEvent.click(within(dialog).getByRole("button", { name: "Guardar" }));
    expect(api.add).toHaveBeenCalledWith("2026-11-02", "Hay fila", "Santuario Toshogu");
  });

  it("cada uno edita las suyas; cualquiera borra", async () => {
    const api = shared({ notes: [note("a"), note("b", { author: "cris" })] });
    render(<DayDetail day={day} shared={api} />);
    const list = within(section()).getByRole("list", { name: "Notas" });
    const [theirs, mine] = within(list).getAllByRole("listitem");
    expect(within(theirs).queryByRole("button", { name: "Editar nota" })).toBeNull();

    await userEvent.click(within(mine).getByRole("button", { name: "Editar nota" }));
    const box = within(mine).getByRole("textbox", { name: "Editar nota" });
    await userEvent.clear(box);
    await userEvent.type(box, "Mejor al mediodía");
    await userEvent.click(within(mine).getByRole("button", { name: "Guardar" }));
    expect(api.edit).toHaveBeenCalledWith("b", "Mejor al mediodía");

    await userEvent.click(within(theirs).getByRole("button", { name: "Borrar nota" }));
    expect(api.remove).toHaveBeenCalledWith("a");
  });

  it("marca las nuevas y las da por vistas", () => {
    const fresh = note("n");
    const api = shared({ notes: [fresh], unseen: [fresh, note("otro-dia", { day: "2026-11-05" })] });
    render(<DayDetail day={day} shared={api} />);
    expect(within(section()).getByText("Nueva")).toBeTruthy();
    expect(api.markSeen).toHaveBeenCalledWith(["n"]);
  });
});

describe("DayDetail: Google Maps", () => {
  const places = { Asakusa: [35.71, 139.79] as [number, number], "Tobu-Nikko": [36.74, 139.62] as [number, number] };

  it("cada lugar se abre en Google Maps", () => {
    render(<DayDetail day={day} />);
    const link = screen.getByRole("link", { name: "Abrir Santuario Toshogu en Google Maps" });
    expect(link.getAttribute("href")).toBe("https://www.google.com/maps/search/?api=1&query=36.758%2C139.599");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("el recorrido del día vuelve al hospedaje, y lo lejano (Nikko) queda para el tren", () => {
    render(<DayDetail day={day} />);
    const links = screen.getAllByRole("link", { name: /^Recorrido/ });
    expect(links.map((l) => l.getAttribute("aria-label"))).toEqual(["Recorrido B → Hospedaje a pie en Google Maps"]);
    expect(links[0].getAttribute("href")).toContain("origin=35.71%2C139.79&destination=35.7119%2C139.7983");
  });

  it("sale del hospedaje cuando los lugares quedan cerca", () => {
    const near = makeDay("2026-11-03", "Mar", { pois: [{ name: "Ameyoko", coords: [35.71, 139.7745] }] });
    render(<DayDetail day={near} />);
    expect(screen.getByRole("link", { name: /^Recorrido/ }).getAttribute("aria-label")).toBe(
      "Recorrido Hospedaje → Hospedaje a pie en Google Maps"
    );
  });

  it("los hospedajes abren su punto en Google Maps", () => {
    const yesterday = makeDay("2026-11-01", "Dom", { accommodation: "Tokyo Ueno New Izu Hotel", accommodationCoords: [35.7119, 139.7983] });
    const today = makeDay("2026-11-02", "Lun", { accommodation: "Nikko Guesthouse", accommodationCoords: [36.75, 139.6] });
    render(<DayDetail day={today} morningLodging={yesterday} places={places} />);
    expect(screen.getByRole("link", { name: "Abrir Tokyo Ueno New Izu Hotel en Google Maps" }).getAttribute("href")).toBe(
      "https://www.google.com/maps/search/?api=1&query=35.7119%2C139.7983"
    );
    expect(screen.getByRole("link", { name: "Abrir Nikko Guesthouse en Google Maps" }).getAttribute("href")).toBe(
      "https://www.google.com/maps/search/?api=1&query=36.75%2C139.6"
    );
  });
});

describe("DayDetail: listas", () => {
  const sharedWithLists = (lists: { id: string; title: string; day: string | null }[]) =>
    makeSharedApi({ lists: lists.map((l) => ({ ...l, author: "cris", createdAt: 1 })) });

  it("muestra solo las listas de ese día y las abre", async () => {
    const onOpenList = vi.fn();
    const shared = sharedWithLists([
      { id: "hoy", title: "Compras para Nikko", day: "2026-11-02" },
      { id: "otro", title: "Regalos", day: "2026-12-05" },
      { id: "sin", title: "Empacar", day: null },
    ]);
    render(<DayDetail day={day} shared={shared} onOpenList={onOpenList} />);
    const section = screen.getByRole("region", { name: "Listas del día" });
    expect(within(section).queryByText("Regalos")).toBeNull();
    expect(within(section).queryByText("Empacar")).toBeNull();
    await userEvent.click(within(section).getByRole("button", { name: /Compras para Nikko/ }));
    expect(onOpenList).toHaveBeenCalledWith({ listId: "hoy" });
  });

  it("un día sin listas no muestra la sección, pero deja crear una para ese día", async () => {
    const onOpenList = vi.fn();
    render(<DayDetail day={day} shared={sharedWithLists([])} onOpenList={onOpenList} />);
    expect(screen.queryByRole("region", { name: "Listas del día" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Lista para este día" }));
    expect(onOpenList).toHaveBeenCalledWith({ day: "2026-11-02" });
  });
});
