using System.ComponentModel.DataAnnotations;
using System.Globalization;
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

var api = app.MapGroup("/api").AddEndpointFilter(async (context, next) =>
{
	var request = context.HttpContext.Request;
	context.HttpContext.Response.Headers.CacheControl = "no-store";

	if (!HttpMethods.IsGet(request.Method) &&
		(!request.HasJsonContentType() || request.Headers["Sec-Fetch-Site"] == "cross-site"))
	{
		return Results.Json(new { error = "Неподдерживаемый запрос." }, statusCode: 415);
	}

	return await next(context);
});

api.MapGet("/services", () => Results.Ok(store.ListServices()));
api.MapGet("/services/{slug}/reviews", (string slug) => Results.Ok(store.ListReviews(slug)));

var auth = api.MapGroup("/auth");
var customer = api.MapGroup("").AddEndpointFilter(async (context, next) =>
{
	var http = context.HttpContext;
	var token = ReadToken(http);
	var session = token is null ? null : store.FindSession(token, DateTimeOffset.UtcNow.ToUnixTimeSeconds());

	if (session is null)
	{
		return Results.Json(new { error = "Войдите в аккаунт." }, statusCode: 401);
	}

	http.Items[typeof(Session)] = session;
	return await next(context);
});

customer.MapGet("/cart", (HttpContext context) => CartResponse(context));
customer.MapPost("/cart/add", (ServiceSelection input, HttpContext context) =>
{
	if (input.Slug is not { Length: > 0 and <= 100 }) return BadRequest("Выберите услугу.");

	return store.AddToCart(Current(context).UserId, input.Slug)
		? CartResponse(context)
		: Results.Conflict(new { error = "Услуга недоступна или достигнут предел количества." });
});
customer.MapPost("/cart/remove", (ServiceSelection input, HttpContext context) =>
{
	if (input.Slug is not { Length: > 0 and <= 100 }) return BadRequest("Выберите услугу.");

	store.RemoveFromCart(Current(context).UserId, input.Slug);
	return CartResponse(context);
});
customer.MapPost("/orders", (Delivery input, HttpContext context) =>
{
	var address = input.Address?.Trim();
	if (address is not { Length: >= 5 and <= 300 } || input.RequestKey == Guid.Empty)
	{
		return BadRequest("Укажите полный адрес доставки.");
	}

	if (!DateOnly.TryParseExact(input.DeliveryDate, "yyyy-MM-dd", CultureInfo.InvariantCulture,
		DateTimeStyles.None, out var date) || date < Today())
	{
		return BadRequest("Дата доставки должна быть сегодня или позже.");
	}

	var reference = store.Checkout(Current(context).UserId, address, date, input.RequestKey);
	return reference is null
		? Results.Conflict(new { error = "Корзина пуста." })
		: Results.Json(new { reference }, statusCode: 201);
});
customer.MapGet("/orders", (HttpContext context) => Results.Ok(store.ListOrders(Current(context).UserId)));

customer.MapPost("/services/{slug}/reviews", (string slug, ReviewInput input, HttpContext context) =>
{
	var comment = input.Comment?.Trim();
	if (input.Rating is < 1 or > 5 || comment is not { Length: >= 3 and <= 1200 })
	{
		return BadRequest("Выберите оценку от 1 до 5 и напишите от 3 до 1200 символов.");
	}

	return store.AddReview(Current(context).UserId, slug, input.Rating, comment)
		? Results.Json(store.ListReviews(slug), statusCode: 201)
		: Results.NotFound(new { error = "Услуга не найдена." });
});
customer.MapPut("/profile", (ProfileInput input, HttpContext context) =>
{
	var email = NormalizeEmail(input.Email);
	var name = input.FullName?.Trim();
	var phone = input.Phone?.Trim();
	var address = input.DefaultAddress?.Trim() ?? "";

	if (email is null || !ValidContact(name, phone) || address.Length > 300)
	{
		return BadRequest("Проверьте имя, email, телефон и адрес.");
	}

	if (!store.UpdateProfile(Current(context).UserId, email, name!, phone!, address))
	{
		return Results.Conflict(new { error = "Этот email уже используется." });
	}

	var session = store.FindSession(ReadToken(context)!, DateTimeOffset.UtcNow.ToUnixTimeSeconds());
	return session is null ? Results.Unauthorized() : Results.Ok(new { user = session.Profile });
});
customer.MapPost("/profile/password", (PasswordInput input, HttpContext context) =>
{
	if (!ValidPassword(input.CurrentPassword) || !ValidPassword(input.NewPassword) ||
		input.CurrentPassword == input.NewPassword)
	{
		return BadRequest("Введите текущий и новый пароль. Новый пароль должен отличаться от текущего.");
	}

	var session = Current(context);
	var account = store.FindAccount(session.Profile.Email);
	if (account is null || account.Id != session.UserId ||
		VerifyPassword(account, session.Profile.Email, input.CurrentPassword!) == PasswordVerificationResult.Failed)
	{
		return BadRequest("Текущий пароль неверен.");
	}

	return store.ChangePassword(account, passwords.HashPassword(account.Email, input.NewPassword!), ReadToken(context)!)
		? Results.Ok(new { changed = true })
		: Results.Conflict(new { error = "Пароль уже изменился. Обновите страницу." });
}).RequireRateLimiting("credentials");

auth.MapPost("/register", (Credentials credentials, HttpContext context) =>
{
	var email = NormalizeEmail(credentials.Email);
	var name = credentials.FullName?.Trim();
	var phone = credentials.Phone?.Trim();
	if (email is null || !ValidPassword(credentials.Password) || !ValidContact(name, phone))
	{
		return BadRequest("Укажите имя, корректный email, телефон и пароль от 8 до 128 символов.");
	}

	var hash = passwords.HashPassword(email, credentials.Password!);
	if (!store.Register(email, hash, name!, phone!))
	{
		return Results.Conflict(new { error = "Аккаунт с таким email уже существует." });
	}

	var profile = StartSession(context, store.FindAccount(email)!);
	return Results.Json(new { user = profile }, statusCode: 201);
}).RequireRateLimiting("credentials");

auth.MapPost("/login", (Credentials credentials, HttpContext context) =>
{
	var email = NormalizeEmail(credentials.Email);
	if (email is null || !ValidPassword(credentials.Password))
	{
		return BadRequest("Укажите корректный email и пароль длиной от 8 до 128 символов.");
	}

	var account = store.FindAccount(email);
	var password = credentials.Password!;
	var verification = VerifyPassword(account, email, password);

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
	var user = token is null ? null : store.FindSession(token, DateTimeOffset.UtcNow.ToUnixTimeSeconds())?.Profile;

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

IResult CartResponse(HttpContext context) => Results.Ok(new
{
	cart = store.ReadCart(Current(context).UserId),
	today = Today().ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
});

PasswordVerificationResult VerifyPassword(Account? account, string email, string password) =>
	account?.LegacySalt is { } salt
		? VerifyLegacy(password, salt, account.PasswordHash)
		: passwords.VerifyHashedPassword(email, account?.PasswordHash ?? dummyPassword, password);

static Session Current(HttpContext context) => (Session)context.Items[typeof(Session)]!;

static DateOnly Today() => DateOnly.FromDateTime(DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(3)).DateTime);

static IResult BadRequest(string message) => Results.BadRequest(new { error = message });

Profile StartSession(HttpContext context, Account account)
{
	var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
	var now = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
	store.CreateSession(account.Id, HashToken(token), ReadToken(context), now, now + sessionSeconds);

	var settings = CookieSettings(context);
	settings.MaxAge = TimeSpan.FromSeconds(sessionSeconds);
	context.Response.Cookies.Append(sessionCookie, token, settings);

	return store.FindSession(HashToken(token), now)!.Profile;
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

static string? NormalizeEmail(string? value)
{
	var email = value?.Trim().ToLowerInvariant();
	return email is { Length: > 0 and <= 254 } && new EmailAddressAttribute().IsValid(email) &&
		!email.Any(char.IsWhiteSpace) ? email : null;
}

static bool ValidPassword(string? password) => password is { Length: >= 8 and <= 128 };

static bool ValidContact(string? name, string? phone) =>
	name is { Length: >= 2 and <= 120 } && phone is { Length: <= 32 } &&
	phone.Count(char.IsAsciiDigit) is >= 7 and <= 15 &&
	phone.All(character => char.IsAsciiDigit(character) || "+ ()-".Contains(character));

static PasswordVerificationResult VerifyLegacy(string password, byte[] salt, string hash)
{
	// lab 2 used node's default scrypt parameters
	var candidate = SCrypt.Generate(Encoding.UTF8.GetBytes(password), salt, 16384, 8, 1, 64);

	return CryptographicOperations.FixedTimeEquals(candidate, Convert.FromHexString(hash))
		? PasswordVerificationResult.SuccessRehashNeeded
		: PasswordVerificationResult.Failed;
}

sealed record Credentials(string? Email, string? Password, string? FullName, string? Phone);
sealed record ServiceSelection(string? Slug);
sealed record ReviewInput(int Rating, string? Comment);
sealed record Delivery(string? Address, string? DeliveryDate, Guid RequestKey);
sealed record ProfileInput(string? Email, string? FullName, string? Phone, string? DefaultAddress);
sealed record PasswordInput(string? CurrentPassword, string? NewPassword);
