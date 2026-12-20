import "dotenv/config";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";
import { storeCaughtMail } from "../src/server/mail";

const port = Number(process.env.MAIL_CATCHER_PORT ?? 1025);

const server = new SMTPServer({
  disabledCommands: ["AUTH", "STARTTLS"],
  onData(stream, _session, callback) {
    simpleParser(stream)
      .then(async (mail) => {
        const addressText = (value: typeof mail.to) =>
          !value ? "" : Array.isArray(value) ? value.map((item) => item.text).join(", ") : value.text;
        await storeCaughtMail({
          to: addressText(mail.to),
          from: addressText(mail.from),
          subject: mail.subject ?? "",
          text: mail.text ?? "",
          html: typeof mail.html === "string" ? mail.html : undefined,
        });
        callback();
      })
      .catch((error) => callback(error));
  },
});

server.listen(port, "127.0.0.1", () => {
  console.log(`AttendFlow mail catcher listening on ${port}`);
});
