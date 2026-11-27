# Bloco 7 - Catálogo de Softwares e Licenças

## 1. Objetivo

Este documento lista os softwares usados no desenvolvimento e na execução do SpotMeet, com a versão e a licença de cada um: linguagens e plataformas, ferramentas, serviços externos e as bibliotecas do servidor e do aplicativo.

As tabelas das seções 5 e 6 são geradas por script a partir do `backend/pom.xml`, do `SpotMeetApp/package.json` e do `SpotMeetApp/package-lock.json` (seção 8). As licenças das bibliotecas são as declaradas pelos próprios pacotes; quando um pacote não declara licença, a tabela mostra "não declarada".

Todas as tecnologias usadas são gratuitas e não exigem assinatura, como pede a disciplina: as bibliotecas têm licenças de código aberto (seções 5 e 6), as linguagens e ferramentas são gratuitas (seções 2 e 3) e os serviços são usados em contas e planos gratuitos (seção 4).

A única exceção quanto à licença são 12 pacotes do aplicativo que não declaram licença: o `@expo/ngrok-bin` e as versões dele para cada sistema operacional (seção 6.3). Eles também são gratuitos: vêm do npm junto com as outras dependências e são usados só no desenvolvimento.

Licenças permissivas (MIT, ISC, Apache-2.0, BSD e semelhantes) permitem usar, alterar e distribuir o código, pedindo que o aviso de direitos autorais e o texto da licença acompanhem as cópias. As de copyleft fraco (MPL-2.0, EPL e LGPL) pedem, além disso, que quem distribuir a biblioteca, mesmo sem alterá-la, informe a licença dela e onde obter o código-fonte, e que as alterações feitas na própria biblioteca sejam publicadas na mesma licença; o resto do projeto não precisa adotar a licença delas.

O repositório do SpotMeet tem o código da equipe e os scripts do Maven Wrapper (`mvnw` e `mvnw.cmd`, seção 5.2), que trazem o cabeçalho da licença Apache-2.0. As bibliotecas não estão nele: o Maven e o npm as baixam dos repositórios oficiais, como foram publicadas, e o projeto não altera nenhuma. As obrigações de distribuição valem para quem distribuir o que é gerado a partir do código, como o JAR do servidor, que contém as bibliotecas de execução da seção 5.3, ou o APK, que contém o código do aplicativo e os pacotes usados por ele.

## 2. Linguagens e Plataformas

| Software | Versão | Uso no projeto | Licença |
|---|---|---|---|
| Java, pelo JDK Eclipse Temurin (distribuição do OpenJDK da Eclipse Adoptium) | 21 | Linguagem e máquina virtual do servidor; também é usado na compilação local do APK e pelo PlantUML | GPL-2.0 com Classpath Exception |
| TypeScript | 6.0.3 | Linguagem do aplicativo | Apache-2.0 |
| JavaScript (ECMAScript) | | Código gerado a partir do TypeScript, executado pelo aplicativo e pelo Node.js | Padrão ECMA-262, público e sem licença de uso |
| Node.js, com o npm | 22.13 ou superior | Executa o Expo CLI, o npm e os testes do aplicativo; também gera o manual de uso (`Doc/06`) a partir dos tópicos da Ajuda | MIT (Node.js) e Artistic-2.0 (npm) |
| Expo SDK | 58 (pacote `expo` 58.1.0) | Módulos nativos, Expo CLI e geração do APK | MIT |
| React Native | 0.88.1 | Interface nativa para Android e iOS com uma única base de código | MIT |
| React | 19.3.0 | Componentes da interface | MIT |
| PostgreSQL | 18 | Banco de dados | PostgreSQL License (permissiva, semelhante à MIT e à BSD) |

O projeto exige o Java 21 (`<java.version>21</java.version>` no `pom.xml`). A equipe usa o Eclipse Temurin 21; outra distribuição do OpenJDK 21 também serve.

## 3. Ferramentas de Desenvolvimento

| Ferramenta | Versão | Uso no projeto | Licença |
|---|---|---|---|
| Android Studio | | Android SDK e compilação local do APK pelo Gradle (seção 4.1) | Gratuito; termos de uso do Google (Android Software Development Kit License Agreement) |
| Gradle | A do projeto Android gerado pelo `expo prebuild` | Compilação local do APK | Apache-2.0 |
| Visual Studio Code | | Edição do código e da documentação | Gratuito; o código-fonte (Code - OSS) é MIT e a versão distribuída pela Microsoft segue a licença de produto da Microsoft |
| Git | | Controle de versão | GPL-2.0 |
| Docker (Docker Engine) | | PostgreSQL num contêiner durante o desenvolvimento; opcional, porque o servidor também funciona com o PostgreSQL instalado no computador | Apache-2.0 |
| PlantUML | 1.2026.9 | Diagramas do Doc/05 (fontes `.puml` em `Doc/imagens/diagramas/`) | GPL-3.0 (arquivo `plantuml-1.2026.9.jar`) |
| Google Chrome | | Impressão em PDF, sem janela, de materiais da equipe escritos em HTML | Gratuito; termos de serviço do Google Chrome (baseado no Chromium, BSD-3-Clause) |
| Python 3 | | Scripts internos da equipe que montam e conferem a documentação, como o Doc/05, os diagramas e este catálogo | PSF License (Python-2.0) |
| cURL | | Testes das rotas da API e medição do tempo de resposta | Licença curl (permissiva, semelhante à MIT) |
| Expo Go | Versão para o Expo SDK 58 | Execução do aplicativo no celular, Android ou iPhone, sem gerar o APK | MIT (repositório `expo/expo`) |
| EAS CLI | 14.0.0 ou superior (exigência do `eas.json`), pelo `npx eas-cli` | Pedido da compilação do APK ao EAS Build | MIT |

O Maven, que compila o servidor, está na seção 5.2, porque a versão dele é fixada no repositório.

## 4. Serviços e Contas

| Serviço | Uso no projeto | Plano |
|---|---|---|
| Expo e EAS Build | Conta do projeto no Expo; o EAS Build compila o APK na nuvem (`npx eas-cli build --platform android --profile preview`) | Plano gratuito, sem assinatura |
| Túnel do Expo | Acesso do Expo Go ao computador quando os dois não estão na mesma rede (`npx expo start --tunnel`), pelo pacote `@expo/ngrok` | Usa a configuração do próprio Expo, sem conta no ngrok |
| Google Cloud | Projeto com os IDs de cliente do login com Google: o cliente Web, que o servidor usa para conferir o token, e o cliente Android, ligado ao pacote e à assinatura do APK. O servidor baixa as chaves públicas do Google em `https://www.googleapis.com/oauth2/v3/certs` | Sem custo e sem assinatura |
| Gmail | Envio dos códigos de verificação e dos avisos pelo SMTP (`smtp.gmail.com`, porta 587, com STARTTLS), com uma conta Gmail e uma senha de app | Conta gratuita |
| GitHub | Repositório do código e da documentação, e wiki | Conta gratuita |

Nenhum desses serviços é obrigatório para rodar o sistema: sem a conta do Gmail, o código de verificação aparece no console do servidor; o login com Google é só uma alternativa ao login com e-mail e senha; e o aplicativo também roda pelo Expo Go, sem APK.

### 4.1. APK sem o EAS

O APK também pode ser gerado no próprio computador, pelo Gradle, sem o EAS e sem conta no Expo. É preciso o Android Studio (Android SDK) e o JDK 21, apontado pelo `JAVA_HOME`: com versões mais novas do Java, como a que acompanha o Android Studio, a etapa de compilação nativa (CMake) falha. No PowerShell:

```powershell
cd SpotMeetApp
npm install
npx expo prebuild --platform android --clean
cd android
.\gradlew.bat assembleRelease
```

O APK fica em `SpotMeetApp/android/app/build/outputs/apk/release/app-release.apk`. Ele sai assinado com a chave de depuração do projeto Android, e não com a do EAS. O login com Google exige que a assinatura do APK esteja registrada no cliente Android do Google Cloud, onde está a do EAS; para usá-lo nesse APK, é preciso registrar também a assinatura dele. O login com e-mail e senha funciona normalmente.

## 5. Servidor

### 5.1. Dependências Diretas

O `backend/pom.xml` declara 12 dependências. As que não têm versão no `pom.xml` recebem a do Spring Boot 3.3.5, definida pelo projeto pai `spring-boot-starter-parent`. A licença vem do `.pom` de cada biblioteca no cache local do Maven, ou do `.pom` pai, quando a própria biblioteca não declara.

| Dependência | Versão | Versão definida por | Escopo | Licença | Uso |
|---|---|---|---|---|---|
| `org.springframework.boot:spring-boot-starter-web` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | API REST (Spring MVC) e Tomcat embutido |
| `org.springframework.boot:spring-boot-starter-data-jpa` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | Repositórios e mapeamento objeto-relacional (Hibernate) |
| `org.postgresql:postgresql` | 42.7.4 | Spring Boot 3.3.5 | `runtime` | BSD-2-Clause | Driver JDBC do PostgreSQL |
| `org.springframework.boot:spring-boot-starter-security` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | Autenticação, autorização e BCrypt |
| `org.springframework.boot:spring-boot-starter-actuator` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | Rotas de saúde e de informação do servidor |
| `org.springframework.boot:spring-boot-starter-mail` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | Envio dos e-mails por SMTP |
| `org.springframework.boot:spring-boot-starter-validation` | 3.3.5 | Spring Boot 3.3.5 | `compile` | Apache-2.0 | Validação dos DTOs |
| `io.jsonwebtoken:jjwt-api` | 0.12.6 | pom.xml | `compile` | Apache-2.0 | Token JWT: interface usada pelo código |
| `io.jsonwebtoken:jjwt-impl` | 0.12.6 | pom.xml | `runtime` | Apache-2.0 | Token JWT: geração e conferência |
| `io.jsonwebtoken:jjwt-jackson` | 0.12.6 | pom.xml | `runtime` | Apache-2.0 | Token JWT: leitura e escrita do JSON |
| `org.springframework.boot:spring-boot-starter-test` | 3.3.5 | Spring Boot 3.3.5 | `test` | Apache-2.0 | Testes automatizados (JUnit 5, Mockito, MockMvc) |
| `org.springframework.security:spring-security-test` | 6.3.4 | Spring Boot 3.3.5 | `test` | Apache-2.0 | Testes das rotas com usuário autenticado |

Escopos: `compile`, usada pelo código e incluída no servidor; `runtime`, incluída no servidor, mas não usada diretamente pelo código; `test`, usada só nos testes automatizados.

### 5.2. Compilação

| Software | Versão | Uso | Licença |
|---|---|---|---|
| `org.springframework.boot:spring-boot-starter-parent` | 3.3.5 | Projeto pai: versões das dependências do Spring Boot | Apache-2.0 |
| `org.springframework.boot:spring-boot-maven-plugin` | 3.3.5 | Gera o JAR executável e o `spring-boot:run` | Apache-2.0 |
| Apache Maven | 3.9.16 | Compila, testa e executa o servidor | Apache-2.0 |
| Maven Wrapper (`mvnw` e `mvnw.cmd`) | 3.3.4 | Baixa o Maven na versão certa, sem instalação | Apache-2.0 |

As versões do Maven e do Maven Wrapper vêm do `backend/.mvn/wrapper/maven-wrapper.properties`.

### 5.3. Bibliotecas Trazidas pelas Dependências

As dependências diretas trazem outras bibliotecas, como o Tomcat, o Hibernate e o Jackson. Contando as diretas, o Maven resolve 85 bibliotecas para a execução e mais 27 só para os testes. Licenças:

| Licença | Execução | Testes | Permissiva |
|---|---|---|---|
| Apache-2.0 | 62 | 17 | Sim |
| EDL-1.0 | 7 | 0 | Sim |
| EPL-2.0 | 1 | 6 | Não |
| MIT | 3 | 2 | Sim |
| BSD-3-Clause | 1 | 2 | Sim |
| EPL-1.0 / LGPL-2.1 | 2 | 0 | Não |
| EPL-2.0 / GPL-2.0-with-classpath-exception | 2 | 0 | Não |
| LGPL-2.1-or-later | 2 | 0 | Não |
| BSD-2-Clause | 1 | 0 | Sim |
| CC0-1.0 | 1 | 0 | Sim |
| CC0-1.0 / BSD-2-Clause | 1 | 0 | Sim |
| EPL-2.0 / EDL-1.0 | 1 | 0 | Sim |
| EPL-2.0 / GPL-2.0-with-classpath-exception / EDL-1.0 | 1 | 0 | Sim |
| **Total** | **85** | **27** | |

Quando o `.pom` declara mais de uma licença, a tabela mostra todas, separadas por barra. Nas bibliotecas atuais, são licenças alternativas: vale qualquer uma delas. Por isso a coluna "Permissiva" é "Sim" quando pelo menos uma das licenças é permissiva.

O JAR do servidor, gerado pelo `spring-boot-maven-plugin`, não tem as 12 bibliotecas `spring-boot-starter-*` da execução: elas só agrupam outras dependências, que entram no JAR. O plugin acrescenta o `spring-boot-jarmode-tools` (Apache-2.0), que lista e extrai as camadas do JAR. Por isso o JAR tem 74 bibliotecas.

### 5.4. Bibliotecas do Servidor sem Licença Permissiva

Bibliotecas em que nenhuma das licenças declaradas é permissiva. Todas são de código aberto e gratuitas, e o projeto não altera nenhuma delas. As de escopo `test` são usadas só nos testes e não entram no JAR.

| Biblioteca | Versão | Licença | Escopo | Trazida por |
|---|---|---|---|---|
| `ch.qos.logback:logback-classic` | 1.5.11 | EPL-1.0 / LGPL-2.1 | `compile` | `spring-boot-starter-web` |
| `ch.qos.logback:logback-core` | 1.5.11 | EPL-1.0 / LGPL-2.1 | `compile` | `spring-boot-starter-web` |
| `jakarta.annotation:jakarta.annotation-api` | 2.1.1 | EPL-2.0 / GPL-2.0-with-classpath-exception | `compile` | `spring-boot-starter-web` |
| `jakarta.transaction:jakarta.transaction-api` | 2.0.1 | EPL-2.0 / GPL-2.0-with-classpath-exception | `compile` | `spring-boot-starter-data-jpa` |
| `org.aspectj:aspectjweaver` | 1.9.22.1 | EPL-2.0 | `compile` | `spring-boot-starter-data-jpa` |
| `org.hibernate.common:hibernate-commons-annotations` | 6.0.6.Final | LGPL-2.1-or-later | `runtime` | `spring-boot-starter-data-jpa` |
| `org.hibernate.orm:hibernate-core` | 6.5.3.Final | LGPL-2.1-or-later | `compile` | `spring-boot-starter-data-jpa` |
| `org.junit.jupiter:junit-jupiter` | 5.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |
| `org.junit.jupiter:junit-jupiter-api` | 5.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |
| `org.junit.jupiter:junit-jupiter-engine` | 5.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |
| `org.junit.jupiter:junit-jupiter-params` | 5.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |
| `org.junit.platform:junit-platform-commons` | 1.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |
| `org.junit.platform:junit-platform-engine` | 1.10.5 | EPL-2.0 | `test` | `spring-boot-starter-test` |

- EPL e LGPL: copyleft fraco. Quem distribuir o JAR do servidor, que contém essas bibliotecas, precisa incluir com ele o aviso de que elas estão lá, o texto das licenças e a indicação de onde obter o código-fonte delas. As alterações feitas na própria biblioteca precisam ser publicadas na mesma licença; o resto do projeto não precisa adotar essas licenças.
- GPL-2.0 com Classpath Exception: a mesma licença do OpenJDK; a exceção permite usar a biblioteca sem que a GPL passe para o resto do projeto.

## 6. Aplicativo

### 6.1. Dependências Diretas

O `SpotMeetApp/package.json` declara 32 dependências: 29 do aplicativo (`dependencies`) e 3 de desenvolvimento (`devDependencies`). A versão instalada vem do `package-lock.json`, e a licença, do campo `license` do lock ou do `package.json` do pacote em `node_modules`.

| Pacote | Tipo | Versão pedida | Versão instalada | Licença | Uso |
|---|---|---|---|---|---|
| `@react-native-async-storage/async-storage` | dependência | `2.2.0` | 2.2.0 | MIT | Endereço do servidor e preferências do bloqueio biométrico |
| `@react-native-community/datetimepicker` | dependência | `9.2.1` | 9.2.1 | MIT | Seletores de data e de hora do celular |
| `@react-native-google-signin/google-signin` | dependência | `^17.0.0` | 17.0.0 | MIT | Login com Google no Android |
| `@react-native-vector-icons/ionicons` | dependência | `13.1.5` | 13.1.5 | MIT | Ícones |
| `@react-navigation/bottom-tabs` | dependência | `^7.18.16` | 7.18.16 | MIT | Abas inferiores |
| `@react-navigation/native` | dependência | `^7.3.16` | 7.3.16 | MIT | Base da navegação entre telas |
| `@react-navigation/native-stack` | dependência | `^7.18.8` | 7.18.8 | MIT | Pilha de telas |
| `expo` | dependência | `~58.1.0` | 58.1.0 | MIT | Expo SDK 58: módulos nativos e ferramentas do Expo |
| `expo-application` | dependência | `~58.1.2` | 58.1.2 | MIT | Versão instalada do aplicativo |
| `expo-build-properties` | dependência | `~58.0.12` | 58.0.12 | MIT | Configuração da compilação nativa |
| `expo-constants` | dependência | `~58.0.16` | 58.0.16 | MIT | Configuração do ambiente |
| `expo-document-picker` | dependência | `~58.0.5` | 58.0.5 | MIT | Escolha do arquivo anexado à pauta |
| `expo-file-system` | dependência | `~58.0.15` | 58.0.15 | MIT | Gravação e leitura de fotos e anexos |
| `expo-image-manipulator` | dependência | `~58.0.16` | 58.0.16 | MIT | Recorte e redução da foto de perfil |
| `expo-image-picker` | dependência | `~58.0.10` | 58.0.10 | MIT | Foto de perfil pela câmera ou pela galeria |
| `expo-local-authentication` | dependência | `~58.0.3` | 58.0.3 | MIT | Bloqueio biométrico |
| `expo-network` | dependência | `~58.0.6` | 58.0.6 | MIT | Endereço do aparelho na rede, para localizar o servidor |
| `expo-print` | dependência | `~58.0.9` | 58.0.9 | MIT | Geração do PDF das votações da reunião e do manual |
| `expo-secure-store` | dependência | `~58.0.3` | 58.0.3 | MIT | Sessão guardada de forma protegida com a biometria ativada |
| `expo-sharing` | dependência | `~58.0.24` | 58.0.24 | MIT | Abertura do anexo baixado e dos PDFs em outro aplicativo |
| `expo-splash-screen` | dependência | `~58.0.15` | 58.0.15 | MIT | Tela de abertura |
| `expo-status-bar` | dependência | `~58.0.5` | 58.0.5 | MIT | Barra de status |
| `react` | dependência | `19.3.0` | 19.3.0 | MIT | Componentes da interface |
| `react-dom` | dependência | `19.3.0` | 19.3.0 | MIT | Modo web do Expo (script `web`); o aplicativo não é publicado na web |
| `react-hook-form` | dependência | `7.90.0` | 7.90.0 | MIT | Formulários e validação dos campos |
| `react-native` | dependência | `0.88.1` | 0.88.1 | MIT | Interface nativa Android e iOS |
| `react-native-safe-area-context` | dependência | `~5.11.1` | 5.11.1 | MIT | Áreas seguras da tela |
| `react-native-screens` | dependência | `~4.30.0` | 4.30.1 | MIT | Telas nativas da navegação |
| `react-native-web` | dependência | `^0.21.4` | 0.21.4 | MIT | Modo web do Expo (script `web`); o aplicativo não é publicado na web |
| `@expo/ngrok` | desenvolvimento | `^4.1.3` | 4.1.3 | BSD-2-Clause | Túnel do Expo (`npx expo start --tunnel`) |
| `@types/react` | desenvolvimento | `~19.3.0` | 19.3.0 | MIT | Tipos do React para o TypeScript |
| `typescript` | desenvolvimento | `~6.0.3` | 6.0.3 | Apache-2.0 | Verificação de tipos (`npx tsc --noEmit`) |

### 6.2. Todos os Pacotes do package-lock.json

O `package-lock.json` tem 606 pacotes, contando as dependências das dependências. Desses, 44 são só de desenvolvimento e 34 são opcionais: versões de uma mesma ferramenta para cada sistema operacional e processador, das quais o npm instala só a do computador. Licenças:

| Licença | Pacotes | Permissiva |
|---|---|---|
| MIT | 523 | Sim |
| ISC | 31 | Sim |
| MPL-2.0 | 12 | Não |
| não declarada | 12 | Não |
| Apache-2.0 | 7 | Sim |
| BSD-2-Clause | 5 | Sim |
| BSD-3-Clause | 5 | Sim |
| (MIT OR CC0-1.0) | 2 | Sim |
| BlueOak-1.0.0 | 2 | Sim |
| Unlicense | 2 | Sim |
| (BSD-3-Clause OR GPL-2.0) | 1 | Sim |
| (MIT OR Apache-2.0) | 1 | Sim |
| 0BSD | 1 | Sim |
| CC-BY-4.0 | 1 | Não |
| Python-2.0 | 1 | Sim |
| **Total** | **606** | |

Nas expressões com `OR`, vale qualquer uma das licenças; elas são permissivas quando pelo menos uma das opções é.

### 6.3. Pacotes sem Licença Declarada ou sem Licença Permissiva

| Pacote | Versão | Licença | Trazido por | Opcional |
|---|---|---|---|---|
| `@expo/ngrok-bin` | 2.3.42 | não declarada | `devDependencies` | Não |
| `@expo/ngrok-bin-darwin-arm64` | 2.3.41 | não declarada | `devDependencies` | Sim (darwin, arm64) |
| `@expo/ngrok-bin-darwin-x64` | 2.3.41 | não declarada | `devDependencies` | Sim (darwin, x64) |
| `@expo/ngrok-bin-freebsd-ia32` | 2.3.41 | não declarada | `devDependencies` | Sim (freebsd, ia32) |
| `@expo/ngrok-bin-freebsd-x64` | 2.3.41 | não declarada | `devDependencies` | Sim (freebsd, x64) |
| `@expo/ngrok-bin-linux-arm` | 2.3.41 | não declarada | `devDependencies` | Sim (linux, arm) |
| `@expo/ngrok-bin-linux-arm64` | 2.3.41 | não declarada | `devDependencies` | Sim (linux, arm64) |
| `@expo/ngrok-bin-linux-ia32` | 2.3.41 | não declarada | `devDependencies` | Sim (linux, ia32) |
| `@expo/ngrok-bin-linux-x64` | 2.3.41 | não declarada | `devDependencies` | Sim (linux, x64) |
| `@expo/ngrok-bin-sunos-x64` | 2.3.41 | não declarada | `devDependencies` | Sim (sunos, x64) |
| `@expo/ngrok-bin-win32-ia32` | 2.3.41 | não declarada | `devDependencies` | Sim (win32, ia32) |
| `@expo/ngrok-bin-win32-x64` | 2.3.41 | não declarada | `devDependencies` | Sim (win32, x64) |
| `caniuse-lite` | 1.0.30001820 | CC-BY-4.0 | `dependencies` | Não |
| `lightningcss` | 1.33.0 | MPL-2.0 | `dependencies` | Não |
| `lightningcss-android-arm64` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (android, arm64) |
| `lightningcss-darwin-arm64` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (darwin, arm64) |
| `lightningcss-darwin-x64` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (darwin, x64) |
| `lightningcss-freebsd-x64` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (freebsd, x64) |
| `lightningcss-linux-arm-gnueabihf` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (linux, arm) |
| `lightningcss-linux-arm64-gnu` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (linux, arm64) |
| `lightningcss-linux-arm64-musl` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (linux, arm64) |
| `lightningcss-linux-x64-gnu` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (linux, x64) |
| `lightningcss-linux-x64-musl` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (linux, x64) |
| `lightningcss-win32-arm64-msvc` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (win32, arm64) |
| `lightningcss-win32-x64-msvc` | 1.33.0 | MPL-2.0 | `dependencies` | Sim (win32, x64) |

- Pacotes `@expo/ngrok-bin`: trazem o programa do ngrok, usado pelo túnel do Expo (`npx expo start --tunnel`), e não declaram licença. Os instalados também não têm arquivo de licença.
- CC-BY-4.0: licença Creative Commons para dados e conteúdo, não para código. Quem redistribuir os dados precisa dar o crédito ao autor, indicar a licença, com o link dela, e dizer se fez alterações.
- MPL-2.0: copyleft fraco, por arquivo. Quem distribuir um programa que contenha os arquivos da biblioteca precisa informar onde obter o código-fonte deles, e quem alterar esses arquivos precisa publicar as alterações na mesma licença; o resto do projeto não precisa adotar a MPL.
- `lightningcss`: vem do `@expo/metro-config` e é usado pelo Metro, que monta o pacote JavaScript do aplicativo, só durante a compilação. Nenhum arquivo dele está no pacote JavaScript do aplicativo, e ele não tem código nativo para o Android; por isso não entra no APK.
- `caniuse-lite`: vem do `browserslist`, usado pelo `@expo/metro-config` só durante a compilação. Nenhum arquivo dele está no pacote JavaScript do aplicativo, e ele não tem código nativo para o Android; por isso não entra no APK.

## 7. Licença do SpotMeet

O código do SpotMeet é distribuído sob a licença MIT, no arquivo `LICENSE` da raiz do repositório. Ela vale para o código escrito pela equipe. Os scripts do Maven Wrapper continuam com a licença Apache-2.0, indicada no cabeçalho deles, e cada biblioteca continua com a própria licença, listada nas seções 5 e 6.

## 8. Como o Catálogo Foi Gerado

As seções 5 e 6 foram geradas por um script em Python da equipe, que lê o `backend/pom.xml`, o `backend/.mvn/wrapper/maven-wrapper.properties`, os arquivos `.pom` do cache local do Maven (`~/.m2/repository`), o `SpotMeetApp/package.json`, o `SpotMeetApp/package-lock.json` e o `package.json` dos pacotes em `SpotMeetApp/node_modules`. Assim, as versões e as licenças são as que estão de fato no projeto, e não uma lista escrita à mão.

Quando as dependências mudam, o script é rodado de novo, depois de testar o servidor uma vez (`./mvnw test`; no Windows, `.\mvnw.cmd test`), para o Maven baixar as bibliotecas e os `.pom`, e de rodar o `npm install` no `SpotMeetApp`.

Última geração: 27/11/2026.
