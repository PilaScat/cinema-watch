import { describe, expect, it } from "vitest";
import { readableName } from "../src/theatre-names.js";

describe("readable name of a cinema", () => {
  it.each([
    ["CINEMA TEATRO BELLINI MONTAGNANA", "Cinema Teatro Bellini Montagnana"],
    ["CINEMA TEATRO DELLE ARTI GALLARATE", "Cinema Teatro delle Arti Gallarate"],
    ["CINEMA VITTORIA DI DIAMANTE", "Cinema Vittoria di Diamante"],
    ["MEGACINE LA SPEZIA", "Megacine La Spezia"],
    ["IL PICCOLO MATERA", "Il Piccolo Matera"],
    ["DI FRANCESCA CEFALU PA", "Di Francesca Cefalu PA"],
    ["VIP NOVARA", "VIP Novara"],
    ["OZ BRESCIA", "OZ Brescia"],
    ["CT IL PROSCENIO", "CT Il Proscenio"],
    ["SANT'ANGELO LENTATE", "Sant'Angelo Lentate"],
    ["CINEMA TEATRO AGORA'", "Cinema Teatro Agora'"],
    ["POLITEAMA-KAROL-ARTANIS CALTAGIRONE", "Politeama-Karol-Artanis Caltagirone"],
    ["CINELANDIA BORGO S. DALMAZZO", "Cinelandia Borgo S. Dalmazzo"],
    ["CINE4 CITYPLEX ALBA", "Cine4 Cityplex Alba"],
    ["CULT!", "Cult!"],
    ["CINEMA GIOVANNI XXIII", "Cinema Giovanni XXIII"],
    ["SALA 3D BARI", "Sala 3D Bari"],
    ["SALA PIÙ", "Sala Più"],
  ])("turns %s into %s", (written, read) => {
    expect(readableName(written)).toBe(read);
  });

  it.each(["UCI Cinemas Verona", "Eplanet LOPO", "IMG Cinemas Mestre", "Pop Up Cinema Jolly 4 K", "18"])("leaves %s alone", (name) => {
    expect(readableName(name)).toBe(name);
  });

  it("takes away double spaces and can run twice", () => {
    expect(readableName(" Cityplex Moderno   Sassari ")).toBe("Cityplex Moderno Sassari");
    expect(readableName(readableName("CINEMA DELLE VALLI"))).toBe("Cinema delle Valli");
  });
});
