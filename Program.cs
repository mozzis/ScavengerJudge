using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.StaticFiles;

var builder = WebApplication.CreateBuilder(args);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase);

var photoRoot = Path.GetFullPath(builder.Configuration["PhotoRoot"]
    ?? throw new InvalidOperationException("PhotoRoot is not set in appsettings.json"));
var dataFile = Path.Combine(builder.Environment.ContentRootPath, builder.Configuration["DataFile"] ?? "judging.json");
var bonus = builder.Configuration.GetValue("MostPhotosBonus", 5);

var store = new JudgingStore(dataFile);
var photos = new PhotoLibrary(photoRoot);

var app = builder.Build();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // Always re-check the page code so browsers pick up changes without a hard refresh.
    OnPrepareResponse = ctx => ctx.Context.Response.Headers.CacheControl = "no-cache",
});

// ---- Players -------------------------------------------------------------
app.MapGet("/api/players", () =>
{
    var board = Scoring.Leaderboard(photos, store, bonus);
    return board.OrderBy(p => p.Player, StringComparer.OrdinalIgnoreCase).Select(p =>
    {
        var cover = photos.Photos(p.Player).FirstOrDefault();
        return new
        {
            p.Player, p.PhotoCount, p.Judged, p.ScoreSum, p.Bonus, p.Total,
            TotalFiles = photos.Photos(p.Player).Count(),
            Cover = cover is null ? null : $"/photo/{Uri.EscapeDataString(p.Player)}/{Uri.EscapeDataString(cover)}",
        };
    });
});

app.MapGet("/api/players/{player}/photos", (string player) =>
{
    if (!photos.PlayerExists(player)) return Results.NotFound();
    var list = photos.Photos(player).Select(f =>
    {
        var j = store.Get(player, f);
        return new
        {
            File = f,
            Url = $"/photo/{Uri.EscapeDataString(player)}/{Uri.EscapeDataString(f)}",
            Description = j?.Description ?? "",
            Score = j?.Score,
            Excluded = j?.Excluded ?? false,
            Suggestion = PhotoLibrary.SuggestFromFileName(f),
        };
    });
    return Results.Ok(list);
});

// ---- Judging -------------------------------------------------------------
app.MapPut("/api/photos/{player}/{file}", (string player, string file, Judgement body) =>
{
    if (!photos.PhotoExists(player, file)) return Results.NotFound();
    if (body.Score is < 1 or > 5) return Results.BadRequest("Score must be 1-5 or empty.");
    // Descriptions match regardless of case/spacing; reuse the spelling already in use so they group cleanly.
    var desc = Regex.Replace((body.Description ?? "").Trim(), @"\s+", " ");
    var existing = store.FindDescription(desc, except: (player, file));
    var clean = body with { Description = existing ?? desc };
    store.Set(player, file, clean);
    return Results.Ok(clean);
});

// ---- Descriptions (best-photo judging) ------------------------------------
app.MapGet("/api/descriptions", () =>
{
    var rows = new List<(string Key, string Description, string Player, string File, int? Score)>();
    foreach (var player in photos.Players())
        foreach (var f in photos.Photos(player))
        {
            var j = store.Get(player, f);
            if (j is null || j.Excluded || string.IsNullOrWhiteSpace(j.Description)) continue;
            rows.Add((JudgingStore.DescriptionKey(j.Description), j.Description.Trim(), player, f, j.Score));
        }

    return rows.GroupBy(r => r.Key)
        .Select(g => new
        {
            // Show the most common spelling of the description.
            Description = g.GroupBy(r => r.Description).OrderByDescending(x => x.Count()).First().Key,
            Photos = g.OrderByDescending(r => r.Score ?? 0).ThenBy(r => r.Player)
                .Select(r => new
                {
                    r.Player,
                    r.File,
                    r.Score,
                    Url = $"/photo/{Uri.EscapeDataString(r.Player)}/{Uri.EscapeDataString(r.File)}",
                })
        })
        .OrderBy(d => d.Description, StringComparer.OrdinalIgnoreCase);
});

// ---- Leaderboard + export ------------------------------------------------
app.MapGet("/api/leaderboard", () =>
    Scoring.Leaderboard(photos, store, bonus).OrderByDescending(p => p.Total).ThenBy(p => p.Player));

app.MapGet("/api/export.csv", () =>
{
    static string Q(string? s) => "\"" + (s ?? "").Replace("\"", "\"\"") + "\"";
    var sb = new StringBuilder("Player,File,Description,Score,Excluded\r\n");
    foreach (var player in photos.Players())
        foreach (var f in photos.Photos(player))
        {
            var j = store.Get(player, f);
            sb.Append($"{Q(player)},{Q(f)},{Q(j?.Description)},{j?.Score},{(j?.Excluded == true ? "yes" : "")}\r\n");
        }
    return Results.File(Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray(),
        "text/csv", "scavenger-hunt-judging.csv");
});

// ---- Photo files (read-only) ---------------------------------------------
var types = new FileExtensionContentTypeProvider();
types.Mappings[".heic"] = "image/heic";
types.Mappings[".heif"] = "image/heif";
types.Mappings[".avif"] = "image/avif";
types.Mappings[".webp"] = "image/webp";

app.MapGet("/photo/{player}/{file}", (string player, string file) =>
{
    var path = photos.ResolvePhoto(player, file);
    if (path is null) return Results.NotFound();
    if (!types.TryGetContentType(path, out var ct)) ct = "application/octet-stream";
    return Results.File(path, ct, enableRangeProcessing: true);
});

app.Lifetime.ApplicationStarted.Register(() =>
{
    var port = new Uri((app.Urls.FirstOrDefault() ?? "http://0.0.0.0:8080").Replace("0.0.0.0", "localhost").Replace("[::]", "localhost")).Port;
    Console.WriteLine();
    Console.WriteLine($"Photos:  {photoRoot}");
    Console.WriteLine($"Data:    {dataFile}");
    Console.WriteLine("Open on any device on this network:");
    Console.WriteLine($"   http://{Dns.GetHostName()}:{port}/");
    foreach (var ip in LocalIPv4())
        Console.WriteLine($"   http://{ip}:{port}/");
    Console.WriteLine("Press Ctrl+C to stop.");
});

app.Run();

static IEnumerable<string> LocalIPv4() =>
    NetworkInterface.GetAllNetworkInterfaces()
        .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType != NetworkInterfaceType.Loopback)
        .SelectMany(n => n.GetIPProperties().UnicastAddresses)
        .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork)
        .Select(a => a.Address.ToString())
        .Distinct();

// ===========================================================================

record Judgement(string? Description, int? Score, bool Excluded);

record PlayerSummary(string Player, int PhotoCount, int Judged, int ScoreSum, int Bonus, int Total);

static class Scoring
{
    public static List<PlayerSummary> Leaderboard(PhotoLibrary photos, JudgingStore store, int bonus)
    {
        var rows = photos.Players().Select(p =>
        {
            int count = 0, judged = 0, sum = 0;
            foreach (var f in photos.Photos(p))
            {
                var j = store.Get(p, f);
                if (j?.Excluded == true) continue;
                count++;
                if (!string.IsNullOrWhiteSpace(j?.Description) || j?.Score is not null) judged++;
                sum += j?.Score ?? 0;
            }
            return (Player: p, Count: count, Judged: judged, Sum: sum);
        }).ToList();

        var max = rows.Count == 0 ? 0 : rows.Max(r => r.Count);
        return rows.Select(r =>
        {
            var b = max > 0 && r.Count == max ? bonus : 0;   // ties all get the bonus
            return new PlayerSummary(r.Player, r.Count, r.Judged, r.Sum, b, r.Sum + b);
        }).ToList();
    }
}

class PhotoLibrary(string root)
{
    static readonly HashSet<string> ImageExt = new(StringComparer.OrdinalIgnoreCase)
        { ".jpg", ".jpeg", ".png", ".gif", ".heic", ".heif", ".webp", ".bmp", ".avif", ".tif", ".tiff" };

    public IEnumerable<string> Players() =>
        Directory.Exists(root)
            ? Directory.EnumerateDirectories(root).Select(Path.GetFileName).OfType<string>()
                .Where(n => !n.StartsWith('.')).Order(StringComparer.OrdinalIgnoreCase)
            : [];

    public bool PlayerExists(string player) => PlayerDir(player) is not null;

    public IEnumerable<string> Photos(string player)
    {
        var dir = PlayerDir(player);
        if (dir is null) return [];
        return Directory.EnumerateFiles(dir)
            .Where(f => ImageExt.Contains(Path.GetExtension(f)))
            .Select(Path.GetFileName).OfType<string>()
            .Order(NaturalComparer.Instance);
    }

    public bool PhotoExists(string player, string file) => ResolvePhoto(player, file) is not null;

    public string? ResolvePhoto(string player, string file)
    {
        var dir = PlayerDir(player);
        if (dir is null || file.IndexOfAny(['/', '\\']) >= 0 || file is "." or "..") return null;
        var path = Path.GetFullPath(Path.Combine(dir, file));
        return path.StartsWith(dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
               && File.Exists(path) && ImageExt.Contains(Path.GetExtension(path)) ? path : null;
    }

    string? PlayerDir(string player)
    {
        if (string.IsNullOrWhiteSpace(player) || player.IndexOfAny(['/', '\\']) >= 0 || player is "." or "..") return null;
        var dir = Path.GetFullPath(Path.Combine(root, player));
        return Directory.Exists(dir) ? dir : null;
    }

    /// Some players named their files after the card ("santa hat.heic"); offer that as a suggestion.
    /// Camera / messaging names (GUIDs, hashes, IMG_1234) contain digits, so skip anything with digits.
    public static string? SuggestFromFileName(string file)
    {
        var stem = Path.GetFileNameWithoutExtension(file).Trim();
        return stem.Length >= 2 && !stem.Any(char.IsDigit) && stem.Any(char.IsLetter) ? stem : null;
    }
}

class JudgingStore
{
    readonly string _path;
    readonly object _lock = new();
    readonly Dictionary<string, Judgement> _data;
    static readonly JsonSerializerOptions Json = new() { WriteIndented = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase };

    public JudgingStore(string path)
    {
        _path = path;
        _data = File.Exists(path)
            ? JsonSerializer.Deserialize<Dictionary<string, Judgement>>(File.ReadAllText(path), Json) ?? []
            : [];
        _data = new Dictionary<string, Judgement>(_data, StringComparer.OrdinalIgnoreCase);
    }

    static string Key(string player, string file) => $"{player}/{file}";

    /// Case-insensitive, whitespace-insensitive comparison key for descriptions.
    public static string DescriptionKey(string? d) => Regex.Replace((d ?? "").Trim(), @"\s+", " ").ToLowerInvariant();

    /// The spelling already used by another photo for the same description, if any.
    public string? FindDescription(string description, (string Player, string File) except)
    {
        var key = DescriptionKey(description);
        if (key.Length == 0) return null;
        var self = Key(except.Player, except.File);
        lock (_lock)
            return _data.Where(kv => !string.Equals(kv.Key, self, StringComparison.OrdinalIgnoreCase)
                                     && DescriptionKey(kv.Value.Description) == key)
                        .Select(kv => kv.Value.Description).FirstOrDefault();
    }

    public Judgement? Get(string player, string file)
    {
        lock (_lock) return _data.GetValueOrDefault(Key(player, file));
    }

    public void Set(string player, string file, Judgement j)
    {
        lock (_lock)
        {
            if (string.IsNullOrEmpty(j.Description) && j.Score is null && !j.Excluded) _data.Remove(Key(player, file));
            else _data[Key(player, file)] = j;
            var tmp = _path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(_data, Json));
            File.Move(tmp, _path, overwrite: true);
        }
    }
}

class NaturalComparer : IComparer<string>
{
    public static readonly NaturalComparer Instance = new();
    static readonly Regex Chunks = new(@"\d+|\D+", RegexOptions.Compiled);

    public int Compare(string? a, string? b)
    {
        var xa = Chunks.Matches(a ?? ""); var xb = Chunks.Matches(b ?? "");
        for (int i = 0; i < Math.Min(xa.Count, xb.Count); i++)
        {
            string ca = xa[i].Value, cb = xb[i].Value;
            int c = char.IsDigit(ca[0]) && char.IsDigit(cb[0]) && ca.Length < 18 && cb.Length < 18
                ? long.Parse(ca).CompareTo(long.Parse(cb))
                : string.Compare(ca, cb, StringComparison.OrdinalIgnoreCase);
            if (c != 0) return c;
        }
        return xa.Count.CompareTo(xb.Count);
    }
}
