using Microsoft.Data.Sqlite;

sealed partial class Store
{
	private readonly string connectionString;

	public Store(string path)
	{
		Directory.CreateDirectory(Path.GetDirectoryName(path)!);
		connectionString = new SqliteConnectionStringBuilder
		{
			DataSource = path,
			ForeignKeys = true,
			DefaultTimeout = 5
		}.ToString();

		using var connection = Open();
		using var transaction = connection.BeginTransaction();
		using var schema = Command(connection, """
			CREATE TABLE IF NOT EXISTS Roles (
				Id INTEGER PRIMARY KEY,
				Name TEXT NOT NULL UNIQUE
			);
			CREATE TABLE IF NOT EXISTS Users (
				Id INTEGER PRIMARY KEY,
				Email TEXT NOT NULL UNIQUE COLLATE NOCASE,
				PasswordHash TEXT NOT NULL,
				LegacySalt BLOB,
				RoleId INTEGER NOT NULL REFERENCES Roles(Id)
			);
			CREATE TABLE IF NOT EXISTS Services (
				Id TEXT PRIMARY KEY,
				Name TEXT NOT NULL,
				Category TEXT NOT NULL,
				Description TEXT NOT NULL,
				DurationMinutes INTEGER NOT NULL CHECK (DurationMinutes > 0),
				Price INTEGER NOT NULL CHECK (Price >= 0),
				Image TEXT NOT NULL,
				SortOrder INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS Appointments (
				Id INTEGER PRIMARY KEY,
				UserId INTEGER NOT NULL REFERENCES Users(Id),
				ServiceId TEXT NOT NULL REFERENCES Services(Id),
				StartsAtUtc TEXT NOT NULL,
				Status TEXT NOT NULL DEFAULT 'pending'
					CHECK (Status IN ('pending', 'confirmed', 'completed', 'cancelled'))
			);
			CREATE TABLE IF NOT EXISTS Payments (
				Id INTEGER PRIMARY KEY,
				AppointmentId INTEGER NOT NULL REFERENCES Appointments(Id),
				Amount INTEGER NOT NULL CHECK (Amount >= 0),
				Currency TEXT NOT NULL DEFAULT 'RUB',
				Status TEXT NOT NULL DEFAULT 'pending'
					CHECK (Status IN ('pending', 'paid', 'failed', 'refunded')),
				PaidAtUtc TEXT
			);
			CREATE TABLE IF NOT EXISTS AuthSessions (
				TokenHash TEXT PRIMARY KEY,
				UserId INTEGER NOT NULL REFERENCES Users(Id) ON DELETE CASCADE,
				ExpiresAt INTEGER NOT NULL
			);
			CREATE INDEX IF NOT EXISTS IX_AuthSessions_ExpiresAt ON AuthSessions(ExpiresAt);
			CREATE INDEX IF NOT EXISTS IX_Appointments_UserId ON Appointments(UserId);
			CREATE INDEX IF NOT EXISTS IX_Payments_AppointmentId ON Payments(AppointmentId);

			INSERT OR IGNORE INTO Roles (Name) VALUES ('customer'), ('admin');
			INSERT OR IGNORE INTO Services
				(Id, Name, Category, Description, DurationMinutes, Price, Image, SortOrder)
			VALUES
				('walkman', 'Обслуживание Walkman', 'Кассетные плееры', 'Чистка лентопротяжного механизма, проверка пассика и скорости воспроизведения.', 60, 1900, 'walkman', 1),
				('gameboy', 'Диагностика Game Boy', 'Портативные консоли', 'Проверка экрана, звука, кнопок и разъёма для картриджей.', 45, 1200, 'gameboy', 2),
				('polaroid', 'Профилактика Polaroid', 'Моментальные камеры', 'Чистка роликов и проверка подачи кадра, вспышки и затвора.', 50, 1600, 'polaroid', 3),
				('imac', 'Диагностика iMac G3', 'Ретрокомпьютеры', 'Проверка запуска, накопителя, изображения и разъёмов.', 90, 2800, 'imac', 4),
				('ipod', 'Обслуживание iPod Mini', 'MP3-плееры', 'Проверка батареи, колеса управления и синхронизации музыки.', 40, 1400, 'ipod', 5);
			""");
		schema.Transaction = transaction;
		schema.ExecuteNonQuery();

		using var legacy = Command(connection, "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'accounts'");
		legacy.Transaction = transaction;

		InitializeWorkshop(connection, transaction);

		using var imported = Command(connection, "SELECT 1 FROM SchemaChanges WHERE Name = 'legacy-accounts'");
		imported.Transaction = transaction;
		if (legacy.ExecuteScalar() is not null && imported.ExecuteScalar() is null)
		{
			using var import = Command(connection, """
				INSERT OR IGNORE INTO Users (Email, PasswordHash, LegacySalt, RoleId)
				SELECT email, hex(password_hash), salt, (SELECT Id FROM Roles WHERE Name = 'customer')
				FROM accounts;
				INSERT INTO SchemaChanges VALUES ('legacy-accounts');
				""");
			import.Transaction = transaction;
			import.ExecuteNonQuery();
		}

		transaction.Commit();
	}

	public IReadOnlyList<Service> ListServices()
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT c.Slug, s.Name, k.Name, s.Description, s.DurationMinutes, s.Price, s.Image
			FROM Services s JOIN ServiceCatalog c ON c.ServiceId = s.Id
			JOIN Categories k ON k.Name = c.CategoryName
			ORDER BY s.SortOrder, c.Slug
			""");
		using var rows = command.ExecuteReader();
		var services = new List<Service>();

		while (rows.Read())
		{
			services.Add(new Service(rows.GetString(0), rows.GetString(1), rows.GetString(2),
				rows.GetString(3), rows.GetInt32(4), rows.GetInt32(5), rows.GetString(6)));
		}

		return services;
	}

	public Account? FindAccount(string email)
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT u.Id, u.Email, r.Name, u.PasswordHash, u.LegacySalt
			FROM Users u JOIN Roles r ON r.Id = u.RoleId WHERE u.Email = $email
			""", ("$email", email));
		using var row = command.ExecuteReader();

		return row.Read()
			? new Account(row.GetInt64(0), row.GetString(1), row.GetString(2),
				row.GetString(3), row.IsDBNull(4) ? null : row.GetFieldValue<byte[]>(4))
			: null;
	}

	public bool Register(string email, string hash, string fullName, string phone)
	{
		using var connection = Open();
		using var command = Command(connection, """
			INSERT INTO Users (Email, PasswordHash, RoleId, FullName, Phone)
			SELECT $email, $hash, r.Id, $name, $phone FROM Roles r WHERE r.Name = 'customer'
			ON CONFLICT (Email) DO NOTHING
			""", ("$email", email), ("$hash", hash), ("$name", fullName), ("$phone", phone));

		return command.ExecuteNonQuery() == 1;
	}

	public void UpgradePassword(Account account, string hash)
	{
		using var connection = Open();
		using var command = Command(connection, """
			UPDATE Users SET PasswordHash = $hash, LegacySalt = NULL
			WHERE Id = $id AND PasswordHash = $previous
			""", ("$id", account.Id), ("$hash", hash), ("$previous", account.PasswordHash));
		command.ExecuteNonQuery();
	}

	public Session? FindSession(string tokenHash, long now)
	{
		using var connection = Open();
		using var command = Command(connection, """
			SELECT u.Id, u.Email, r.Name, u.FullName, u.Phone, u.DefaultAddress FROM AuthSessions s
			JOIN Users u ON u.Id = s.UserId JOIN Roles r ON r.Id = u.RoleId
			WHERE s.TokenHash = $token AND s.ExpiresAt > $now
			""", ("$token", tokenHash), ("$now", now));
		using var row = command.ExecuteReader();

		return row.Read() ? new Session(row.GetInt64(0), ReadProfile(row)) : null;
	}

	public void CreateSession(long userId, string tokenHash, string? previous, long now, long expires)
	{
		using var connection = Open();
		using var transaction = connection.BeginTransaction();
		using var cleanup = Command(connection, """
			DELETE FROM AuthSessions WHERE ExpiresAt <= $now OR TokenHash = $previous
			""", ("$now", now), ("$previous", (object?)previous ?? DBNull.Value));
		cleanup.Transaction = transaction;
		cleanup.ExecuteNonQuery();

		using var insert = Command(connection, "INSERT INTO AuthSessions VALUES ($token, $user, $expires)",
			("$token", tokenHash), ("$user", userId), ("$expires", expires));
		insert.Transaction = transaction;
		insert.ExecuteNonQuery();

		transaction.Commit();
	}

	public void DeleteSession(string tokenHash)
	{
		using var connection = Open();
		using var command = Command(connection, "DELETE FROM AuthSessions WHERE TokenHash = $token", ("$token", tokenHash));
		command.ExecuteNonQuery();
	}

	private SqliteConnection Open()
	{
		var connection = new SqliteConnection(connectionString);
		connection.Open();
		return connection;
	}

	private static SqliteCommand Command(SqliteConnection connection, string sql, params (string Name, object Value)[] parameters)
	{
		var command = connection.CreateCommand();
		command.CommandText = sql;

		foreach (var (name, value) in parameters)
		{
			command.Parameters.AddWithValue(name, value);
		}

		return command;
	}
}

sealed record Account(long Id, string Email, string Role, string PasswordHash, byte[]? LegacySalt);
sealed record Profile(string Email, string Role, string FullName, string Phone, string DefaultAddress);
sealed record Session(long UserId, Profile Profile);
sealed record Service(string Slug, string Name, string Category, string Description, int DurationMinutes, int Price, string Image);
