using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Identity;
using Org.BouncyCastle.Crypto.Generators;

const string sessionCookie = "replay_api_session";
const int sessionSeconds = 7 * 24 * 60 * 60;

var builder = WebApplication.CreateBuilder(args);
var databasePath = Path.GetFullPath(builder.Configuration["REPLAY_DB_PATH"]
	?? Path.Combine(builder.Environment.ContentRootPath, "..", "..", ".replay-data", "accounts.sqlite"));

builder.WebHost.ConfigureKestrel(options => options.Limits.MaxRequestBodySize = 16 * 1024);
builder.Services.AddProblemDetails();
builder.Services.AddRateLimiter(options =>
{
	options.AddPolicy("credentials", context => RateLimitPartition.GetFixedWindowLimiter(
		context.Connection.RemoteIpAddress?.ToString() ?? "local",
		_ => new FixedWindowRateLimiterOptions
		{
			PermitLimit = 12,
			Window = TimeSpan.FromMinutes(1)
		}));
	options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
	options.OnRejected = (context, cancellationToken) =>
		new ValueTask(context.HttpContext.Response.WriteAsJsonAsync(
			new { error = "Слишком много попыток. Попробуйте через минуту." }, cancellationToken));
});

var app = builder.Build();
var store = new Store(databasePath);
var passwords = new PasswordHasher<string>();
var dummyPassword = passwords.HashPassword("", Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));

app.UseExceptionHandler();
app.UseStatusCodePages();
app.UseRateLimiter();

app.MapGet("/api/services", () => Results.Ok(store.ListServices()));

var auth = app.MapGroup("/api/auth").AddEndpointFilter(async (context, next) =>
{
	var request = context.HttpContext.Request;
	context.HttpContext.Response.Headers.CacheControl = "no-store";

	if (HttpMethods.IsPost(request.Method) &&
		(!request.HasJsonContentType() || request.Headers["Sec-Fetch-Site"] == "cross-site"))
	{
		return Results.Json(new { error = "Неподдерживаемый запрос." }, statusCode: 415);
	}

	return await next(context);
});

auth.MapPost("/register", (Credentials credentials, HttpContext context) =>
{
	var email = NormalizeEmail(credentials);
	if (email is null)
	{
		return InvalidCredentials();
	}

	var hash = passwords.HashPassword(email, credentials.Password!);
	if (!store.Register(email, hash))
	{
		return Results.Conflict(new { error = "Аккаунт с таким email уже существует." });
	}

	var profile = StartSession(context, store.FindAccount(email)!);
	return Results.Json(new { user = profile }, statusCode: 201);
}).RequireRateLimiting("credentials");

auth.MapPost("/login", (Credentials credentials, HttpContext context) =>
{
	var email = NormalizeEmail(credentials);
	if (email is null)
	{
		return InvalidCredentials();
	}

	var account = store.FindAccount(email);
	var password = credentials.Password!;
	var verification = account?.LegacySalt is { } salt
		? VerifyLegacy(password, salt, account.PasswordHash)
		: passwords.VerifyHashedPassword(email, account?.PasswordHash ?? dummyPassword, password);

	if (account is null || verification == PasswordVerificationResult.Failed)
	{
		return Results.Json(new { error = "Неверный email или пароль." }, statusCode: 401);
	}

	if (verification == PasswordVerificationResult.SuccessRehashNeeded)
	{
		store.UpgradePassword(account, passwords.HashPassword(email, password));
	}

	return Results.Ok(new { user = StartSession(context, account) });
}).RequireRateLimiting("credentials");

auth.MapGet("/session", (HttpContext context) =>
{
	var token = ReadToken(context);
	var user = token is null ? null : store.FindSession(token, DateTimeOffset.UtcNow.ToUnixTimeSeconds());

	return Results.Json(new { user }, statusCode: user is null ? 401 : 200);
});

auth.MapPost("/logout", (HttpContext context) =>
{
	var token = ReadToken(context);
	if (token is not null)
	{
		store.DeleteSession(token);
	}

	context.Response.Cookies.Delete(sessionCookie, CookieSettings(context));
	return Results.Ok(new { user = (Profile?)null });
});

app.Run();

Profile StartSession(HttpContext context, Account account)
{
	var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
	var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
	store.CreateSession(account.Id, HashToken(token), ReadToken(context), now, now + sessionSeconds);

	var settings = CookieSettings(context);
	settings.MaxAge = TimeSpan.FromSeconds(sessionSeconds);
	context.Response.Cookies.Append(sessionCookie, token, settings);

	return new Profile(account.Email, account.Role);
}

static string HashToken(string token) => Convert.ToHexString(SHA256.HashData(Encoding.ASCII.GetBytes(token)));

static string? ReadToken(HttpContext context) =>
	context.Request.Cookies.TryGetValue(sessionCookie, out var token) && token.Length == 64
		? HashToken(token)
		: null;

static CookieOptions CookieSettings(HttpContext context) => new()
{
	HttpOnly = true,
	Secure = context.Request.IsHttps,
	SameSite = SameSiteMode.Lax,
	Path = "/"
};

static string? NormalizeEmail(Credentials credentials)
{
	var email = credentials.Email?.Trim().ToLowerInvariant();

	return email is { Length: > 0 and <= 254 } && new EmailAddressAttribute().IsValid(email) &&
		credentials.Password is { Length: >= 8 and <= 128 } ? email : null;
}

static IResult InvalidCredentials() =>
	Results.BadRequest(new { error = "Укажите корректный email и пароль длиной от 8 до 128 символов." });

static PasswordVerificationResult VerifyLegacy(string password, byte[] salt, string hash)
{
	// lab 2 used node's default scrypt parameters
	var candidate = SCrypt.Generate(Encoding.UTF8.GetBytes(password), salt, 16384, 8, 1, 64);

	return CryptographicOperations.FixedTimeEquals(candidate, Convert.FromHexString(hash))
		? PasswordVerificationResult.SuccessRehashNeeded
		: PasswordVerificationResult.Failed;
}

sealed record Credentials(string? Email, string? Password);
