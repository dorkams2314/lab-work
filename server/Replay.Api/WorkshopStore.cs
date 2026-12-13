using Microsoft.Data.Sqlite;

sealed partial class Store
{
	// apply the new schema in place so existing accounts and service prices survive
	private static void InitializeWorkshop(SqliteConnection connection, SqliteTransaction transaction)
	{
		using var columns = Command(connection, "PRAGMA table_info(Users)");
		columns.Transaction = transaction;
		var names = new HashSet<string>();
		using (var rows = columns.ExecuteReader())
		{
			while (rows.Read()) names.Add(rows.GetString(1));
		}

		foreach (var name in new[] { "FullName", "Phone", "DefaultAddress" })
		{
			if (names.Contains(name)) continue;

			using var update = Command(connection, $"ALTER TABLE Users ADD COLUMN {name} TEXT NOT NULL DEFAULT ''");
			update.Transaction = transaction;
			update.ExecuteNonQuery();
		}

		using var schema = Command(connection, """
			CREATE TABLE IF NOT EXISTS SchemaChanges (Name TEXT PRIMARY KEY NOT NULL);
			CREATE TABLE IF NOT EXISTS Categories (Name TEXT PRIMARY KEY NOT NULL);
			CREATE TABLE IF NOT EXISTS ServiceCatalog (
				ServiceId TEXT PRIMARY KEY NOT NULL REFERENCES Services(Id),
				Slug TEXT NOT NULL UNIQUE,
				CategoryName TEXT NOT NULL REFERENCES Categories(Name)
			);
			CREATE TABLE IF NOT EXISTS CartItems (
				UserId INTEGER NOT NULL REFERENCES Users(Id) ON DELETE CASCADE,
				ServiceId TEXT NOT NULL REFERENCES Services(Id),
				Quantity INTEGER NOT NULL CHECK (Quantity BETWEEN 1 AND 99),
				PRIMARY KEY (UserId, ServiceId)
			);
			CREATE TABLE IF NOT EXISTS Reviews (
				Id INTEGER PRIMARY KEY,
				UserId INTEGER NOT NULL REFERENCES Users(Id),
				ServiceId TEXT NOT NULL REFERENCES Services(Id),
				Rating INTEGER NOT NULL CHECK (Rating BETWEEN 1 AND 5),
				Comment TEXT NOT NULL,
				CreatedAt TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS IX_Reviews_ServiceId ON Reviews(ServiceId, Id);
			CREATE TABLE IF NOT EXISTS Orders (
				Id INTEGER PRIMARY KEY,
				UserId INTEGER NOT NULL REFERENCES Users(Id),
				Reference TEXT NOT NULL UNIQUE,
				RequestKey TEXT NOT NULL,
				CreatedAt TEXT NOT NULL,
				DeliveryDate TEXT NOT NULL,
				Address TEXT NOT NULL,
				Status TEXT NOT NULL DEFAULT 'received',
				UNIQUE (UserId, RequestKey)
			);
			CREATE INDEX IF NOT EXISTS IX_Orders_UserId ON Orders(UserId, Id);
			CREATE TABLE IF NOT EXISTS OrderItems (
				OrderId INTEGER NOT NULL REFERENCES Orders(Id),
				ServiceId TEXT NOT NULL REFERENCES Services(Id),
				ServiceName TEXT NOT NULL,
				UnitPrice INTEGER NOT NULL CHECK (UnitPrice >= 0),
				Quantity INTEGER NOT NULL CHECK (Quantity BETWEEN 1 AND 99),
				PRIMARY KEY (OrderId, ServiceId)
			);

			INSERT OR IGNORE INTO Categories SELECT DISTINCT Category FROM Services;
			INSERT OR IGNORE INTO ServiceCatalog (ServiceId, Slug, CategoryName)
			SELECT s.Id, 'repair-' || s.Id, k.Name
			FROM Services s JOIN Categories k ON k.Name = s.Category;
			""");
		schema.Transaction = transaction;
		schema.ExecuteNonQuery();
	}

	public Cart ReadCart(long userId)
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT c.Slug, s.Name, s.Image, s.Price, i.Quantity
			FROM CartItems i JOIN Users u ON u.Id = i.UserId
			JOIN Services s ON s.Id = i.ServiceId JOIN ServiceCatalog c ON c.ServiceId = s.Id
			WHERE u.Id = $user ORDER BY s.SortOrder, c.Slug
			""", ("$user", userId));
		using var rows = command.ExecuteReader();
		var lines = new List<CartLine>();

		while (rows.Read())
		{
			var price = rows.GetInt32(3);
			var quantity = rows.GetInt32(4);
			lines.Add(new CartLine(rows.GetString(0), rows.GetString(1), rows.GetString(2),
				price, quantity, (long)price * quantity));
		}

		return new Cart(lines, lines.Sum(line => line.Quantity), lines.Sum(line => line.Total));
	}

	public bool AddToCart(long userId, string slug)
	{
		using var connection = Open();
		using var command = Command(connection, """
			INSERT INTO CartItems (UserId, ServiceId, Quantity)
			SELECT u.Id, s.Id, 1 FROM Users u CROSS JOIN ServiceCatalog c
			JOIN Services s ON s.Id = c.ServiceId WHERE u.Id = $user AND c.Slug = $slug
			ON CONFLICT (UserId, ServiceId) DO UPDATE SET Quantity = Quantity + 1 WHERE Quantity < 99
			""", ("$user", userId), ("$slug", slug));

		return command.ExecuteNonQuery() == 1;
	}

	public void RemoveFromCart(long userId, string slug)
	{
		using var connection = Open();
		using var command = Command(connection, """
			DELETE FROM CartItems WHERE UserId = $user AND ServiceId IN (
				SELECT s.Id FROM Services s JOIN ServiceCatalog c ON c.ServiceId = s.Id WHERE c.Slug = $slug
			)
			""", ("$user", userId), ("$slug", slug));
		command.ExecuteNonQuery();
	}

	// snapshot the order and clear the cart together; retries return the same reference
	public string? Checkout(long userId, string address, DateOnly deliveryDate, Guid requestKey)
	{
		using var connection = Open();
		using var transaction = connection.BeginTransaction();
		var key = requestKey.ToString("D");
		using var existing = Command(connection, """
			SELECT o.Reference FROM Orders o JOIN Users u ON u.Id = o.UserId
			WHERE u.Id = $user AND o.RequestKey = $key
			""", ("$user", userId), ("$key", key));
		existing.Transaction = transaction;
		if (existing.ExecuteScalar() is string previous) return previous;

		var reference = Guid.NewGuid().ToString("N")[..16].ToUpperInvariant();
		using var create = Command(connection, """
			INSERT INTO Orders (UserId, Reference, RequestKey, CreatedAt, DeliveryDate, Address)
			SELECT u.Id, $reference, $key, $now, $date, $address FROM Users u
			JOIN CartItems i ON i.UserId = u.Id WHERE u.Id = $user LIMIT 1
			RETURNING Id
			""", ("$user", userId), ("$reference", reference), ("$key", key),
			("$now", DateTimeOffset.UtcNow.ToString("O")), ("$date", deliveryDate.ToString("yyyy-MM-dd")), ("$address", address));
		create.Transaction = transaction;
		if (create.ExecuteScalar() is not long orderId) return null;

		using var snapshot = Command(connection, """
			INSERT INTO OrderItems (OrderId, ServiceId, ServiceName, UnitPrice, Quantity)
			SELECT o.Id, s.Id, s.Name, s.Price, i.Quantity FROM Orders o
			JOIN CartItems i ON i.UserId = o.UserId JOIN Services s ON s.Id = i.ServiceId
			WHERE o.Id = $order;
			DELETE FROM CartItems WHERE UserId = $user;
			""", ("$order", orderId), ("$user", userId));
		snapshot.Transaction = transaction;
		snapshot.ExecuteNonQuery();

		transaction.Commit();
		return reference;
	}

	public IReadOnlyList<Order> ListOrders(long userId)
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT o.Reference, o.CreatedAt, o.DeliveryDate, o.Address, o.Status, SUM(i.UnitPrice * i.Quantity)
			FROM Orders o JOIN Users u ON u.Id = o.UserId JOIN OrderItems i ON i.OrderId = o.Id
			WHERE u.Id = $user GROUP BY o.Id ORDER BY o.Id DESC
			""", ("$user", userId));
		using var rows = command.ExecuteReader();
		var orders = new List<Order>();

		while (rows.Read())
		{
			orders.Add(new Order(rows.GetString(0), rows.GetString(1), rows.GetString(2),
				rows.GetString(3), rows.GetString(4), rows.GetInt64(5)));
		}

		return orders;
	}

	public IReadOnlyList<Review> ListReviews(string slug)
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT COALESCE(NULLIF(u.FullName, ''), 'Клиент'), r.Rating, r.Comment, r.CreatedAt
			FROM Reviews r JOIN Users u ON u.Id = r.UserId JOIN ServiceCatalog c ON c.ServiceId = r.ServiceId
			WHERE c.Slug = $slug ORDER BY r.Id DESC
			""", ("$slug", slug));
		using var rows = command.ExecuteReader();
		var reviews = new List<Review>();

		while (rows.Read())
		{
			reviews.Add(new Review(rows.GetString(0), rows.GetInt32(1), rows.GetString(2), rows.GetString(3)));
		}

		return reviews;
	}

	public bool AddReview(long userId, string slug, int rating, string comment)
	{
		using var connection = Open();
		using var command = Command(connection, """
			INSERT INTO Reviews (UserId, ServiceId, Rating, Comment, CreatedAt)
			SELECT u.Id, c.ServiceId, $rating, $comment, $now
			FROM Users u CROSS JOIN ServiceCatalog c WHERE u.Id = $user AND c.Slug = $slug
			""", ("$user", userId), ("$slug", slug), ("$rating", rating), ("$comment", comment),
			("$now", DateTimeOffset.UtcNow.ToString("O")));

		return command.ExecuteNonQuery() == 1;
	}

	public bool UpdateProfile(long userId, string email, string name, string phone, string address)
	{
		using var connection = Open();
		using var command = Command(connection, """
			UPDATE Users SET Email = $email, FullName = $name, Phone = $phone, DefaultAddress = $address
			WHERE Id = $user AND NOT EXISTS (SELECT 1 FROM Users WHERE Email = $email AND Id <> $user)
			""", ("$user", userId), ("$email", email), ("$name", name), ("$phone", phone), ("$address", address));

		return command.ExecuteNonQuery() == 1;
	}

	public bool ChangePassword(Account account, string hash, string tokenHash)
	{
		using var connection = Open();
		using var transaction = connection.BeginTransaction();
		using var update = Command(connection, """
			UPDATE Users SET PasswordHash = $hash, LegacySalt = NULL
			WHERE Id = $user AND PasswordHash = $old
			""", ("$hash", hash), ("$user", account.Id), ("$old", account.PasswordHash));
		update.Transaction = transaction;
		if (update.ExecuteNonQuery() != 1) return false;

		using var revoke = Command(connection, "DELETE FROM AuthSessions WHERE UserId = $user AND TokenHash <> $token",
			("$user", account.Id), ("$token", tokenHash));
		revoke.Transaction = transaction;
		revoke.ExecuteNonQuery();
		transaction.Commit();
		return true;
	}

	private static Profile ReadProfile(SqliteDataReader row) =>
		new(row.GetString(1), row.GetString(2), row.GetString(3), row.GetString(4), row.GetString(5));
}

sealed record Cart(IReadOnlyList<CartLine> Lines, int TotalQuantity, long TotalPrice);
sealed record CartLine(string Slug, string Name, string Image, int Price, int Quantity, long Total);
sealed record Review(string Author, int Rating, string Comment, string CreatedAt);
sealed record Order(string Reference, string CreatedAt, string DeliveryDate, string Address, string Status, long Total);
