# Generates supabase/seed/routes.sql: two rough plans for the Baltic loop.
# NOTE: written clockwise. The live routes were turned counter-clockwise afterwards with
# reverse_routes.sql (Dec 2026); run that again after regenerating and routing.
# H = harbour (overnight), T = turn point. Mode = how the leg INTO the point is travelled.
H, T = "harbour", "turn"
S, M, C = "sail", "motor", "canal"

outbound = [
    ("Brøndby Havn", 55.643, 12.427, H, S),
    ("Drogden", 55.530, 12.700, T, S),
    ("Middelgrunden", 55.700, 12.680, T, S),
    ("København (Svanemøllehavnen)", 55.718, 12.580, H, S),
    ("Helsingør", 56.037, 12.614, H, S),
    ("Höganäs", 56.199, 12.553, H, S),
    ("Kullen", 56.320, 12.430, T, S),
    ("Torekov", 56.425, 12.627, H, S),
    ("Bjäre N", 56.480, 12.620, T, S),
    ("Halmstad", 56.665, 12.855, H, S),
    ("Falkenberg", 56.899, 12.494, H, S),
    ("Varberg", 57.107, 12.244, H, S),
    ("Gottskär", 57.383, 11.936, H, S),
    ("Göteborg approach", 57.600, 11.750, T, S),
    ("Göteborg (Lilla Bommen)", 57.712, 11.966, H, M),
    ("Lilla Edet", 58.133, 12.125, H, M),
    ("Trollhättan", 58.284, 12.287, H, C),
    ("Vänersborg", 58.378, 12.322, H, C),
    ("Dalbosjön", 58.620, 12.850, T, S),
    ("Läckö (Spiken)", 58.672, 13.215, H, S),
    ("Mariestad", 58.710, 13.820, H, S),
    ("Sjötorp", 58.837, 13.977, H, S),
    ("Töreboda", 58.706, 14.125, H, C),
    ("Forsvik", 58.570, 14.440, H, C),
    ("Karlsborg", 58.535, 14.507, H, C),
    ("Motala", 58.537, 15.040, H, S),
    ("Borensberg", 58.564, 15.282, H, C),
    ("Berg", 58.487, 15.527, H, C),
    ("Norsholm", 58.505, 15.972, H, M),
    ("Söderköping", 58.481, 16.322, H, C),
    ("Mem", 58.477, 16.415, H, C),
    ("Slätbaken", 58.415, 16.750, T, M),
    ("Arkösund", 58.490, 16.940, H, S),
    ("Oxelösund", 58.670, 17.100, H, S),
    ("Trosa", 58.890, 17.560, H, S),
    ("Himmerfjärden", 58.950, 17.700, T, S),
    ("Södertälje kanal S", 59.168, 17.646, T, M),
    ("Södertälje", 59.195, 17.628, H, C),
    ("Mälaren E", 59.270, 17.800, T, M),
    ("Mälaren Stockholm", 59.315, 17.970, T, M),
    ("Stockholm (Wasahamnen)", 59.326, 18.091, H, M),
    ("Vaxholm", 59.402, 18.352, H, S),
    ("Möja", 59.550, 18.720, T, S),
    ("Furusund", 59.660, 18.920, H, S),
    ("Arholma", 59.850, 19.100, H, S),
    ("Mariehamn", 60.093, 19.935, H, S),
    ("Degerby", 60.030, 20.380, H, S),
    ("Kökar", 59.920, 20.910, H, S),
    ("Korpo", 60.160, 21.560, H, S),
    ("Nagu", 60.190, 21.910, H, S),
    ("Turku", 60.435, 22.220, H, S),
    ("Nagu S", 60.050, 22.000, T, S),
    ("Kasnäs", 59.920, 22.410, H, S),
    ("Hanko", 59.822, 22.970, H, S),
    ("Ekenäs", 59.970, 23.430, H, S),
    ("Inkoo", 60.040, 24.000, H, S),
    ("Kantvik (Porkkala)", 60.080, 24.380, H, S),
    ("Helsinki", 60.160, 24.960, H, S),
    ("Tallinn", 59.445, 24.750, H, S),
]

# A: west Estonia, Latvia, Lithuania, round Kaliningrad (outside Russian waters), Poland, Germany.
return_a = [
    ("Lohusalu", 59.410, 24.200, H, S),
    ("Dirhami", 59.210, 23.500, H, S),
    ("Vormsi", 59.100, 23.300, T, S),
    ("Haapsalu", 58.950, 23.530, H, S),
    ("Kuivastu", 58.570, 23.390, H, S),
    ("Väinameri S", 58.330, 23.150, T, S),
    ("Kuressaare", 58.240, 22.490, H, S),
    ("Mõntu", 57.955, 22.142, H, S),
    ("Ventspils", 57.396, 21.540, H, S),
    ("Pāvilosta", 56.888, 21.180, H, S),
    ("Liepāja", 56.520, 21.000, H, S),
    ("Šventoji", 56.030, 21.070, H, S),
    ("Klaipėda", 55.710, 21.110, H, S),
    ("Outside Russian waters", 55.200, 19.800, T, S),
    ("Hel", 54.605, 18.800, H, S),
    ("Hel peninsula tip", 54.620, 18.850, T, S),
    ("Władysławowo", 54.795, 18.420, H, S),
    ("Łeba", 54.765, 17.555, H, S),
    ("Ustka", 54.590, 16.855, H, S),
    ("Darłowo", 54.440, 16.380, H, S),
    ("Kołobrzeg", 54.180, 15.555, H, S),
    ("Dziwnów", 54.030, 14.770, H, S),
    ("Świnoujście", 53.910, 14.280, H, S),
    ("Freest", 54.130, 13.720, H, S),
    ("Greifswalder Bodden N", 54.240, 13.400, T, S),
    ("Stralsund", 54.315, 13.100, H, S),
    ("Barhöft", 54.430, 13.030, H, S),
    ("Klintholm", 54.950, 12.470, H, S),
    ("Rødvig", 55.254, 12.375, H, S),
    ("Brøndby Havn", 55.643, 12.427, H, S),
]

# B: same as A through west Estonia to Latvia, then across to Gotland (one overnight leg),
# Öland and the Swedish south-east coast to Bornholm, and home via Skåne and the Falsterbo canal.
return_b = [
    ("Lohusalu", 59.410, 24.200, H, S),
    ("Dirhami", 59.210, 23.500, H, S),
    ("Vormsi", 59.100, 23.300, T, S),
    ("Haapsalu", 58.950, 23.530, H, S),
    ("Kuivastu", 58.570, 23.390, H, S),
    ("Väinameri S", 58.330, 23.150, T, S),
    ("Kuressaare", 58.240, 22.490, H, S),
    ("Mõntu", 57.955, 22.142, H, S),
    ("Ventspils", 57.396, 21.540, H, S),
    ("Fårösund", 57.865, 19.055, H, S),
    ("Fårösund W", 57.915, 18.950, T, M),
    ("Lickershamn", 57.826, 18.515, H, S),
    ("Visby", 57.640, 18.285, H, S),
    ("Klintehamn", 57.388, 18.185, H, S),
    ("Byxelkrok (Öland)", 57.329, 17.004, H, S),
    ("Borgholm", 56.879, 16.651, H, S),
    ("Kalmar", 56.661, 16.366, H, S),
    ("Kristianopel", 56.254, 16.046, H, S),
    ("Karlskrona approach", 56.120, 15.800, T, S),
    ("Karlskrona", 56.161, 15.587, H, S),
    ("Blekinge S", 56.080, 15.350, T, S),
    ("Karlshamn", 56.165, 14.866, H, S),
    ("Hanöbukten", 56.000, 14.800, T, S),
    ("Åhus", 55.930, 14.320, H, S),
    ("Simrishamn", 55.557, 14.358, H, S),
    ("Allinge (Bornholm)", 55.279, 14.801, H, S),
    ("Hammeren", 55.290, 14.740, T, S),
    ("Rønne", 55.100, 14.690, H, S),
    ("Ystad", 55.425, 13.825, H, S),
    ("Gislövs läge", 55.354, 13.230, H, S),
    ("Falsterbokanalen S", 55.392, 12.938, T, S),
    ("Falsterbokanalen N", 55.430, 12.930, T, C),
    ("Dragør", 55.594, 12.672, H, S),
    ("Amager S", 55.550, 12.620, T, S),
    ("Brøndby Havn", 55.643, 12.427, H, S),
]

OLD_NAMES = ['B: Sweden & Bornholm']  # earlier seed names, removed on re-run

plans = [
    ("A: Baltics & Poland", "Return via west Estonia, Latvia, Lithuania, past Kaliningrad (one overnight leg), Poland and Germany.", "#dc2626", True, outbound + return_a),
    ("B: Gotland, Sweden & Bornholm", "Return via west Estonia and Latvia, across to Gotland (one overnight leg Ventspils–Fårösund), Öland, the Swedish south-east coast, Bornholm and Skåne.", "#2563eb", False, outbound + return_b),
]



def write_sql(plans, path=None):
    """routes.sql from plans: lists of (name, lat, lon, kind, mode[, source, leg_note])."""
    import json, os
    q = lambda s: "'" + s.replace("'", "''") + "'"
    out = ["-- Starting routes. Generated by supabase/seed/gen_routes.py (straight lines) or route_auto.py (routed around land).",
           "-- Safe to re-run: deletes and recreates the seeded plans.",
           "delete from public.route_plans where name in (" + ", ".join(q(n) for n in [p[0] for p in plans] + OLD_NAMES) + ");"]
    for sort, (name, desc, color, active, pts) in enumerate(plans):
        out.append(f"with p as (insert into public.route_plans (name, description, color, is_active, sort) values ({q(name)}, {q(desc)}, {q(color)}, {str(active).lower()}, {sort}) returning id)")
        out.append("insert into public.waypoints (plan_id, seq, name, lat, lon, kind, mode, source, leg_note) select p.id, v.seq, v.name, v.lat, v.lon, v.kind, v.mode, v.source, v.leg_note::jsonb from p, (values")
        rows = []
        for i, pt in enumerate(pts):
            n, la, lo, k, m = pt[:5]
            src = pt[5] if len(pt) > 5 else "manual"
            note = q(json.dumps(pt[6], ensure_ascii=False)) if len(pt) > 6 and pt[6] else "null"
            rows.append(f"  ({i}, {q(n)}, {la}, {lo}, {q(k)}, {q(m)}, {q(src)}, {note})")
        out.append(",\n".join(rows))
        out.append(") as v (seq, name, lat, lon, kind, mode, source, leg_note);")
    path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), "routes.sql")
    open(path, "w").write("\n".join(out) + "\n")


if __name__ == "__main__":
    write_sql(plans)
    print(len(outbound), len(return_a), len(return_b))
